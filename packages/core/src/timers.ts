import { prisma } from "@qwik/db";
import { core } from "./context";
import { DomainError } from "./errors";
import { applyAction, callNext } from "./queue";

/**
 * Grace period expired for a CALLED token. If nothing changed since the call
 * (same version), mark it NO_SHOW and automatically call the next customer.
 */
export async function handleNoShowTimer(tokenId: string, version: number): Promise<"no-show" | "stale"> {
  const token = await prisma.token.findUnique({ where: { id: tokenId }, select: { status: true, version: true, counterId: true } });
  if (!token || token.status !== "CALLED" || token.version !== version) return "stale";
  try {
    await applyAction(tokenId, "noShow", { type: "SYSTEM" }, { reason: "grace period expired" });
  } catch (err) {
    if (err instanceof DomainError) return "stale"; // changed concurrently (e.g. staff clicked Start)
    throw err;
  }
  if (token.counterId) {
    try {
      await callNext(token.counterId, { type: "SYSTEM" });
    } catch (err) {
      // Counter paused / busy / nobody waiting: fine, staff will call manually.
      if (!(err instanceof DomainError)) throw err;
    }
  }
  return "no-show";
}

/**
 * Day rollover: token numbers restart at local midnight, so tokens still waiting
 * (or called / on hold) from an earlier day are closed — otherwise "A1" from
 * yesterday and "A1" from today would sit in the same queue.
 * Tokens being served right now are left alone.
 */
export async function expireStaleTokens(branchId?: string): Promise<number> {
  const { localDateString } = await import("./dates");
  const { afterChange } = await import("./broadcast");
  const branches = await prisma.branch.findMany({ where: branchId ? { id: branchId } : {}, select: { id: true, timezone: true } });
  let total = 0;
  for (const b of branches) {
    const today = new Date(`${localDateString(b.timezone)}T00:00:00.000Z`);
    const stale = await prisma.token.findMany({
      where: { branchId: b.id, serviceDate: { lt: today }, status: { in: ["WAITING", "CALLED", "SKIPPED"] } },
      select: { id: true, status: true },
    });
    if (stale.length === 0) continue;
    await prisma.$transaction([
      prisma.token.updateMany({
        where: { id: { in: stale.map((t) => t.id) }, status: { in: ["WAITING", "CALLED", "SKIPPED"] } },
        data: { status: "CANCELLED", cancelledAt: new Date(), version: { increment: 1 } },
      }),
      prisma.tokenEvent.createMany({
        data: stale.map((t) => ({ tokenId: t.id, fromStatus: t.status, toStatus: "CANCELLED" as const, actorType: "SYSTEM" as const, meta: { action: "dayEnded" } })),
      }),
    ]);
    total += stale.length;
    await afterChange(b.id);
  }
  if (total) core().logger.info({ expired: total }, "closed tokens left over from earlier days");
  return total;
}

/**
 * Data retention: anonymize customers who haven't had an active token for
 * `days` days (phone + name removed, history kept for analytics), and clean up
 * old webhook ids and dead sessions.
 */
export async function runRetention(days: number) {
  const cutoff = new Date(Date.now() - days * 86_400_000);
  const anonymized = await prisma.$executeRaw`
    UPDATE customers c SET phone = NULL, name = NULL, "updatedAt" = now()
    WHERE (c.phone IS NOT NULL OR c.name IS NOT NULL)
      AND c."createdAt" < ${cutoff}
      AND NOT EXISTS (
        SELECT 1 FROM tokens t WHERE t."customerId" = c.id
          AND (t."joinedAt" >= ${cutoff} OR t.status IN ('WAITING', 'CALLED', 'SERVING'))
      )`;
  const webhooks = await prisma.processedMessage.deleteMany({ where: { receivedAt: { lt: new Date(Date.now() - 7 * 86_400_000) } } });
  const sessions = await prisma.session.deleteMany({
    where: { OR: [{ expiresAt: { lt: new Date() } }, { revokedAt: { lt: new Date(Date.now() - 7 * 86_400_000) } }] },
  });
  core().logger.info({ anonymized, webhooks: webhooks.count, sessions: sessions.count }, "retention run");
  return { anonymized, webhooks: webhooks.count, sessions: sessions.count };
}
