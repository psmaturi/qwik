/**
 * Socket.io server. Clients send one "subscribe" message per room and get the
 * full current state in the ack — so a reconnect (Wi-Fi drop on the TV) always
 * re-syncs from the database instead of trusting missed events.
 * The Redis adapter makes events reach clients on any API instance.
 */
import type { FastifyInstance } from "fastify";
import { Server } from "socket.io";
import { createAdapter } from "@socket.io/redis-adapter";
import { z } from "zod";
import { prisma } from "@tokenflow/db";
import { displayView, getBranchSnapshot, getPublicTokenStatus, rooms, setBroadcaster, staffView } from "@tokenflow/core";
import { normalizeShortCode } from "@tokenflow/shared";
import { corsOrigins } from "./config";
import { verifyAccessToken } from "./lib/auth";
import { redis } from "./lib/redis";

const subscribeSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("staff"), branchId: z.string().min(1).max(40), accessToken: z.string().min(1) }),
  z.object({ kind: z.literal("display"), shortCode: z.string().min(3).max(20) }),
  z.object({ kind: z.literal("token"), slug: z.string().min(10).max(64) }),
]);

type Ack = (res: { ok: true; room: string; state: unknown } | { ok: false; error: string }) => void;

export function attachRealtime(app: FastifyInstance): Server {
  const io = new Server(app.server, {
    cors: { origin: corsOrigins, credentials: true },
    serveClient: false,
    pingInterval: 20_000,
    pingTimeout: 20_000,
  });
  const pub = redis.duplicate();
  const sub = redis.duplicate();
  io.adapter(createAdapter(pub, sub, { key: "tf:sio" }));

  io.on("connection", (socket) => {
    socket.on("subscribe", async (raw: unknown, ack?: Ack) => {
      const reply: Ack = typeof ack === "function" ? ack : () => {};
      const parsed = subscribeSchema.safeParse(raw);
      if (!parsed.success) return reply({ ok: false, error: "Invalid subscription" });
      const msg = parsed.data;
      try {
        if (msg.kind === "staff") {
          const claims = await verifyAccessToken(msg.accessToken).catch(() => null);
          if (!claims) return reply({ ok: false, error: "Unauthorized" });
          const user = await prisma.user.findUnique({ where: { id: claims.sub }, select: { orgId: true, role: true, branchId: true, isActive: true } });
          const branch = await prisma.branch.findFirst({ where: { id: msg.branchId, orgId: user?.orgId ?? "__none__" }, select: { id: true } });
          const pinned = user?.role === "STAFF" || user?.role === "DISPLAY";
          if (!user?.isActive || !branch || (pinned && user.branchId !== branch.id)) return reply({ ok: false, error: "Forbidden" });
          const room = rooms.staff(branch.id);
          await socket.join(room);
          const snap = await getBranchSnapshot(branch.id);
          return reply({ ok: true, room, state: snap ? staffView(snap) : null });
        }
        if (msg.kind === "display") {
          const branch = await prisma.branch.findUnique({ where: { shortCode: normalizeShortCode(msg.shortCode) }, select: { id: true } });
          if (!branch) return reply({ ok: false, error: "Not found" });
          const room = rooms.display(branch.id);
          await socket.join(room);
          const snap = await getBranchSnapshot(branch.id);
          return reply({ ok: true, room, state: snap ? displayView(snap) : null });
        }
        const status = await getPublicTokenStatus(msg.slug);
        if (!status) return reply({ ok: false, error: "Not found" });
        const room = rooms.token(msg.slug);
        await socket.join(room);
        return reply({ ok: true, room, state: status });
      } catch (err) {
        app.log.error({ err }, "socket subscribe failed");
        return reply({ ok: false, error: "Server error" });
      }
    });

    socket.on("unsubscribe", async (room: unknown) => {
      if (typeof room === "string") await socket.leave(room);
    });
  });

  setBroadcaster(io);
  app.addHook("onClose", async () => {
    setBroadcaster(null);
    await new Promise<void>((resolve) => io.close(() => resolve()));
    await Promise.allSettled([pub.quit(), sub.quit()]);
  });
  return io;
}
