/**
 * Tiny API client. The access token lives in memory only; the refresh token is
 * an httpOnly cookie. On a 401 we refresh once and retry.
 */
let accessToken: string | null = null;
let refreshing: Promise<SessionPayload | null> | null = null;

export interface Profile {
  id: string;
  name: string;
  email: string;
  role: "OWNER" | "MANAGER" | "STAFF" | "DISPLAY";
  branchId: string | null;
  org: { id: string; name: string; type: string; plan: string };
}
export interface SessionPayload {
  accessToken: string;
  user: Profile;
}

export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
    public details?: { fieldErrors?: Record<string, string[]>; formErrors?: string[] } | unknown,
  ) {
    super(message);
  }
  fieldErrors(): Record<string, string> {
    const fe = (this.details as { fieldErrors?: Record<string, string[]> } | undefined)?.fieldErrors ?? {};
    return Object.fromEntries(Object.entries(fe).map(([k, v]) => [k, v[0] ?? "Invalid value"]));
  }
}

export const setAccessToken = (t: string | null) => {
  accessToken = t;
};
export const getAccessToken = () => accessToken;

/** Remembers that this browser has signed in, so anonymous visitors never hit /auth/refresh. */
const HINT = "qwik:signed-in";
export const markSignedIn = (on: boolean) => {
  try {
    if (on) localStorage.setItem(HINT, "1");
    else localStorage.removeItem(HINT);
  } catch {
    /* storage unavailable */
  }
};
export const maySignedIn = () => {
  try {
    return localStorage.getItem(HINT) === "1";
  } catch {
    return true;
  }
};

async function refreshOnce(): Promise<SessionPayload | null> {
  const r = await fetch("/api/auth/refresh", { method: "POST", credentials: "include" });
  if (r.status === 401) markSignedIn(false);
  if (!r.ok) return null;
  markSignedIn(true);
  const body = (await r.json()) as SessionPayload;
  accessToken = body.accessToken;
  return body;
}

export function refreshSession(): Promise<SessionPayload | null> {
  if (!refreshing) {
    refreshing = (async () => {
      // Retry once: another tab may have rotated the cookie a moment ago (or the API was restarting).
      for (let attempt = 0; attempt < 2; attempt++) {
        try {
          const s = await refreshOnce();
          if (s) return s;
        } catch {
          /* network error: retry */
        }
        await new Promise((r) => setTimeout(r, 400));
      }
      return null;
    })().finally(() => {
      refreshing = null;
    });
  }
  return refreshing;
}

interface Options {
  method?: "GET" | "POST" | "PATCH" | "PUT" | "DELETE";
  body?: unknown;
  auth?: boolean;
  signal?: AbortSignal;
}

export async function api<T = unknown>(path: string, opts: Options = {}, retried = false): Promise<T> {
  const headers: Record<string, string> = {};
  if (opts.body !== undefined) headers["content-type"] = "application/json";
  if (opts.auth !== false && accessToken) headers.authorization = `Bearer ${accessToken}`;

  let res: Response;
  try {
    res = await fetch(`/api${path}`, {
      method: opts.method ?? "GET",
      headers,
      body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
      credentials: "include",
      signal: opts.signal,
    });
  } catch {
    throw new ApiError(0, "NETWORK", "Can't reach the server. Check your connection and try again.");
  }

  if (res.status === 401 && opts.auth !== false && !retried) {
    const session = await refreshSession();
    if (session) return api<T>(path, opts, true);
  }
  if (res.status === 204) return undefined as T;

  const text = await res.text();
  const data = text ? JSON.parse(text) : undefined;
  if (!res.ok) {
    const e = data?.error ?? {};
    throw new ApiError(res.status, e.code ?? "ERROR", e.message ?? `Request failed (${res.status})`, e.details);
  }
  return data as T;
}

/** Fetch a binary (e.g. QR PNG) with auth and return an object URL. */
export async function apiBlobUrl(path: string): Promise<string> {
  const doFetch = () =>
    fetch(`/api${path}`, { headers: accessToken ? { authorization: `Bearer ${accessToken}` } : {}, credentials: "include" });
  let res = await doFetch();
  if (res.status === 401 && (await refreshSession())) res = await doFetch();
  if (!res.ok) throw new ApiError(res.status, "ERROR", "Couldn't load the file");
  return URL.createObjectURL(await res.blob());
}
