import "server-only";

const API = process.env.API_INTERNAL_URL ?? "http://localhost:4100";

export interface PublicBranch {
  branch: { name: string; orgName: string; address: string | null; shortCode: string; isOpen: boolean };
}

/** Public branch info for page titles / share previews (server side, cached briefly). */
export async function fetchPublicBranch(shortCode: string): Promise<PublicBranch | null> {
  try {
    const res = await fetch(`${API}/public/b/${encodeURIComponent(shortCode)}`, { next: { revalidate: 60 }, signal: AbortSignal.timeout(4000) });
    return res.ok ? ((await res.json()) as PublicBranch) : null;
  } catch {
    return null;
  }
}
