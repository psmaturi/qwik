"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { api, markSignedIn, maySignedIn, refreshSession, setAccessToken, type Profile, type SessionPayload } from "./api";

interface AuthState {
  user: Profile | null;
  ready: boolean;
  login: (email: string, password: string) => Promise<Profile>;
  register: (input: { orgName: string; orgType: string; name: string; email: string; password: string }) => Promise<Profile>;
  logout: () => Promise<void>;
  reload: () => Promise<void>;
}

const AuthContext = createContext<AuthState | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<Profile | null>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    if (!maySignedIn()) {
      setReady(true);
      return;
    }
    refreshSession().then((s) => {
      setUser(s?.user ?? null);
      setReady(true);
    });
  }, []);

  const accept = useCallback((s: SessionPayload) => {
    setAccessToken(s.accessToken);
    setUser(s.user);
    markSignedIn(true);
    return s.user;
  }, []);

  const value = useMemo<AuthState>(
    () => ({
      user,
      ready,
      login: async (email, password) => accept(await api<SessionPayload>("/auth/login", { method: "POST", body: { email, password }, auth: false })),
      register: async (input) => accept(await api<SessionPayload>("/auth/register", { method: "POST", body: input, auth: false })),
      logout: async () => {
        await api("/auth/logout", { method: "POST", auth: false }).catch(() => {});
        setAccessToken(null);
        setUser(null);
        markSignedIn(false);
      },
      reload: async () => {
        const { user: u } = await api<{ user: Profile }>("/auth/me");
        setUser(u);
      },
    }),
    [user, ready, accept],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthState {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used inside AuthProvider");
  return ctx;
}

/** Renders children only for signed-in users; otherwise sends them to /login. */
export function RequireAuth({ children, roles }: { children: React.ReactNode; roles?: Profile["role"][] }) {
  const { user, ready } = useAuth();
  const router = useRouter();
  const pathname = usePathname();

  useEffect(() => {
    if (ready && !user) router.replace(`/login?next=${encodeURIComponent(pathname)}`);
    else if (ready && user && roles && !roles.includes(user.role)) router.replace(user.role === "STAFF" ? "/staff" : "/app");
  }, [ready, user, roles, router, pathname]);

  if (!ready || !user || (roles && !roles.includes(user.role))) {
    return (
      <div className="grid min-h-dvh place-items-center text-muted" role="status">
        Loading…
      </div>
    );
  }
  return <>{children}</>;
}
