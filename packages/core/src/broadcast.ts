/**
 * After every committed change: bump the branch version, rebuild the snapshot
 * and push it to every audience. The DB is the source of truth — sockets only
 * make it live, and every payload carries `version` so clients can detect gaps
 * and re-fetch.
 *
 * Rooms:
 *   branch:<id>:staff     queue:updated
 *   branch:<id>:display   display:update, display:called
 *   token:<slug>          token:update
 */
import { core } from "./context";
import { enqueueNotification } from "./jobs";
import { bumpVersion, displayView, getBranchSnapshot, publicStatusFromSnapshot, staffView, type BranchSnapshot } from "./snapshot";

export const rooms = {
  staff: (branchId: string) => `branch:${branchId}:staff`,
  display: (branchId: string) => `branch:${branchId}:display`,
  token: (slug: string) => `token:${slug}`,
};

export interface ChangeInfo {
  /** Tokens that left the active lists (completed, cancelled...) still need a final push. */
  changedTokens?: { slug: string; id: string }[];
  /** Set when a token was called / recalled: the TV plays a chime + animation. */
  called?: { displayCode: string; counterName: string; recall?: boolean };
}

async function checkAlmostTurn(s: BranchSnapshot) {
  const { redis } = core();
  const threshold = s.branch.almostTurnThreshold;
  if (threshold <= 0) return;
  for (const svc of s.services) {
    for (const t of svc.tokens) {
      if (t.ahead === null || t.ahead > threshold) continue;
      // SET NX = notify at most once per token.
      const first = await redis.set(`tf:almost:${t.id}`, "1", "EX", 86_400, "NX");
      if (first === "OK") await enqueueNotification(t.id, "ALMOST_TURN", undefined, { whatsapp: t.channel === "WHATSAPP" });
    }
  }
}

export async function afterChange(branchId: string, info: ChangeInfo = {}): Promise<void> {
  const c = core();
  try {
    const version = await bumpVersion(branchId);
    const snapshot = await getBranchSnapshot(branchId, version);
    if (!snapshot) return;

    const b = c.broadcaster;
    if (b) {
      b.to(rooms.staff(branchId)).emit("queue:updated", staffView(snapshot));
      b.to(rooms.display(branchId)).emit("display:update", displayView(snapshot));
      if (info.called) b.to(rooms.display(branchId)).emit("display:called", { ...info.called, version });

      const live = [
        ...snapshot.services.flatMap((s) => s.tokens),
        ...snapshot.counters.flatMap((x) => (x.current ? [x.current] : [])),
        ...snapshot.parked,
      ];
      const liveIds = new Set(live.map((t) => t.id));
      for (const t of live) b.to(rooms.token(t.slug)).emit("token:update", publicStatusFromSnapshot(snapshot, t));
      // Tokens that just finished: tell their page to re-fetch the final state.
      for (const t of info.changedTokens ?? []) {
        if (!liveIds.has(t.id)) b.to(rooms.token(t.slug)).emit("token:refresh", { version });
      }
    }

    await checkAlmostTurn(snapshot);
  } catch (err) {
    // Never fail the user's action because a broadcast failed; clients re-sync on reconnect.
    c.logger.error({ err, branchId }, "afterChange failed");
  }
}

/** Mark a token as "already close to the front" so it doesn't also get an ALMOST_TURN message. */
export async function suppressAlmostTurn(tokenId: string) {
  await core().redis.set(`tf:almost:${tokenId}`, "1", "EX", 86_400);
}
