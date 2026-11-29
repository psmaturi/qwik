/**
 * Analytics: average wait, service time, no-show rate, peak hours heatmap,
 * per-service and daily trends, ratings, and how accurate our wait estimates were.
 * All computed in SQL from tokens + feedback (the token_events audit trail
 * backs the same numbers).
 */
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { Prisma, prisma } from "@tokenflow/db";
import { currentUser } from "../plugins/auth";
import { badRequest } from "../lib/errors";
import { getBranchFor } from "../lib/tenant";

const query = z.object({
  branchId: z.string().min(1).max(40).optional(),
  from: z.iso.date().optional(),
  to: z.iso.date().optional(),
});

const num = (v: unknown) => (v === null || v === undefined ? null : Math.round(Number(v)));

/** CSV cell: quoted, and neutralized against spreadsheet formula injection (=, +, -, @). */
function csvCell(v: unknown): string {
  if (v === null || v === undefined) return "";
  let s = v instanceof Date ? v.toISOString() : String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return `"${s.replace(/"/g, '""')}"`;
}

export default async function analyticsRoutes(app: FastifyInstance) {
  app.addHook("preHandler", app.authenticate);
  app.addHook("preHandler", app.requireRole("OWNER", "MANAGER"));

  /** The business's own data, as CSV (one row per visit). */
  app.get("/analytics/export.csv", async (req, reply) => {
    const me = currentUser(req);
    const q = query.parse(req.query);
    if (q.branchId) await getBranchFor(me, q.branchId);
    const to = q.to ? new Date(`${q.to}T23:59:59.999Z`) : new Date();
    const from = q.from ? new Date(`${q.from}T00:00:00.000Z`) : new Date(to.getTime() - 30 * 86_400_000);
    const rows = await prisma.token.findMany({
      where: { orgId: me.orgId, joinedAt: { gte: from, lte: to }, ...(q.branchId ? { branchId: q.branchId } : {}) },
      include: { branch: { select: { name: true } }, service: { select: { name: true } }, counter: { select: { name: true } }, customer: { select: { name: true, phone: true } }, feedback: { select: { rating: true } } },
      orderBy: { joinedAt: "asc" },
      take: 50_000,
    });
    const header = ["branch", "queue", "token", "status", "channel", "customer_name", "customer_phone", "party_size", "joined_at", "called_at", "served_at", "completed_at", "wait_min", "service_min", "counter", "estimated_wait_min", "rating"];
    const mins = (a: Date | null, b: Date | null) => (a && b ? ((b.getTime() - a.getTime()) / 60000).toFixed(1) : "");
    const lines = rows.map((t) =>
      [
        t.branch.name,
        t.service.name,
        t.displayCode,
        t.status,
        t.channel,
        t.customer?.name,
        t.customer?.phone,
        t.partySize,
        t.joinedAt,
        t.calledAt,
        t.servedAt,
        t.completedAt,
        mins(t.joinedAt, t.calledAt),
        mins(t.servedAt, t.completedAt),
        t.counter?.name,
        t.estWaitSec !== null ? (t.estWaitSec / 60).toFixed(1) : "",
        t.feedback?.rating,
      ]
        .map(csvCell)
        .join(","),
    );
    reply.header("content-type", "text/csv; charset=utf-8");
    reply.header("content-disposition", `attachment; filename="tokenflow-visits-${from.toISOString().slice(0, 10)}-to-${to.toISOString().slice(0, 10)}.csv"`);
    return reply.send(`﻿${header.join(",")}\n${lines.join("\n")}\n`);
  });

  app.get("/analytics", async (req) => {
    const me = currentUser(req);
    const q = query.parse(req.query);
    let timezone = "Asia/Kolkata";
    if (q.branchId) timezone = (await getBranchFor(me, q.branchId)).timezone;

    const to = q.to ? new Date(`${q.to}T23:59:59.999Z`) : new Date();
    const from = q.from ? new Date(`${q.from}T00:00:00.000Z`) : new Date(to.getTime() - 6 * 86_400_000 - (to.getTime() % 86_400_000));
    if (from > to) throw badRequest("`from` must be before `to`");
    if (to.getTime() - from.getTime() > 366 * 86_400_000) throw badRequest("Range can be at most one year");

    const scope = Prisma.sql`t."orgId" = ${me.orgId} AND t."joinedAt" BETWEEN ${from} AND ${to}
      ${q.branchId ? Prisma.sql`AND t."branchId" = ${q.branchId}` : Prisma.empty}`;

    const [summary] = await prisma.$queryRaw<Record<string, unknown>[]>`
      SELECT
        COUNT(*)::int AS joined,
        COUNT(*) FILTER (WHERE status = 'COMPLETED')::int AS completed,
        COUNT(*) FILTER (WHERE status = 'NO_SHOW')::int AS "noShows",
        COUNT(*) FILTER (WHERE status = 'CANCELLED')::int AS cancelled,
        COUNT(*) FILTER (WHERE status IN ('WAITING','CALLED','SERVING'))::int AS active,
        AVG(EXTRACT(EPOCH FROM ("calledAt" - "joinedAt"))) FILTER (WHERE "calledAt" IS NOT NULL) AS "avgWaitSec",
        PERCENTILE_CONT(0.9) WITHIN GROUP (ORDER BY EXTRACT(EPOCH FROM ("calledAt" - "joinedAt"))) FILTER (WHERE "calledAt" IS NOT NULL) AS "p90WaitSec",
        AVG(EXTRACT(EPOCH FROM ("completedAt" - "servedAt"))) FILTER (WHERE "completedAt" IS NOT NULL AND "servedAt" IS NOT NULL) AS "avgServiceSec",
        AVG(ABS("estWaitSec" - EXTRACT(EPOCH FROM ("calledAt" - "joinedAt")))) FILTER (WHERE "estWaitSec" IS NOT NULL AND "calledAt" IS NOT NULL AND "rejoinCount" = 0 AND "lateCount" = 0) AS "estimateErrorSec",
        COUNT(*) FILTER (WHERE "estWaitSec" IS NOT NULL AND "calledAt" IS NOT NULL AND "rejoinCount" = 0 AND "lateCount" = 0)::int AS "estimateSamples",
        COUNT(*) FILTER (WHERE channel = 'WHATSAPP')::int AS whatsapp,
        COUNT(*) FILTER (WHERE channel = 'WEB')::int AS web,
        COUNT(*) FILTER (WHERE channel = 'STAFF')::int AS staff
      FROM tokens t WHERE ${scope}`;

    const heatmap = await prisma.$queryRaw<{ dow: number; hour: number; count: number }[]>`
      SELECT EXTRACT(ISODOW FROM (t."joinedAt" AT TIME ZONE 'UTC') AT TIME ZONE ${timezone})::int AS dow,
             EXTRACT(HOUR FROM (t."joinedAt" AT TIME ZONE 'UTC') AT TIME ZONE ${timezone})::int AS hour,
             COUNT(*)::int AS count
      FROM tokens t WHERE ${scope}
      GROUP BY 1, 2 ORDER BY 1, 2`;

    const daily = await prisma.$queryRaw<Record<string, unknown>[]>`
      SELECT to_char(date_trunc('day', (t."joinedAt" AT TIME ZONE 'UTC') AT TIME ZONE ${timezone}), 'YYYY-MM-DD') AS date,
             COUNT(*)::int AS joined,
             COUNT(*) FILTER (WHERE status = 'COMPLETED')::int AS completed,
             COUNT(*) FILTER (WHERE status = 'NO_SHOW')::int AS "noShows",
             AVG(EXTRACT(EPOCH FROM ("calledAt" - "joinedAt"))) FILTER (WHERE "calledAt" IS NOT NULL) AS "avgWaitSec",
             AVG(EXTRACT(EPOCH FROM ("completedAt" - "servedAt"))) FILTER (WHERE "completedAt" IS NOT NULL AND "servedAt" IS NOT NULL) AS "avgServiceSec"
      FROM tokens t WHERE ${scope}
      GROUP BY 1 ORDER BY 1`;

    const services = await prisma.$queryRaw<Record<string, unknown>[]>`
      SELECT s.id, s.name, s.prefix, b.name AS "branchName",
             COUNT(t.id)::int AS joined,
             COUNT(t.id) FILTER (WHERE t.status = 'COMPLETED')::int AS completed,
             COUNT(t.id) FILTER (WHERE t.status = 'NO_SHOW')::int AS "noShows",
             AVG(EXTRACT(EPOCH FROM (t."calledAt" - t."joinedAt"))) FILTER (WHERE t."calledAt" IS NOT NULL) AS "avgWaitSec",
             AVG(EXTRACT(EPOCH FROM (t."completedAt" - t."servedAt"))) FILTER (WHERE t."completedAt" IS NOT NULL AND t."servedAt" IS NOT NULL) AS "avgServiceSec"
      FROM tokens t JOIN services s ON s.id = t."serviceId" JOIN branches b ON b.id = t."branchId"
      WHERE ${scope}
      GROUP BY s.id, s.name, s.prefix, b.name ORDER BY joined DESC`;

    const [ratings] = await prisma.$queryRaw<Record<string, unknown>[]>`
      SELECT COUNT(f.id)::int AS count, AVG(f.rating) AS average,
             COUNT(*) FILTER (WHERE f.rating = 1)::int AS r1, COUNT(*) FILTER (WHERE f.rating = 2)::int AS r2,
             COUNT(*) FILTER (WHERE f.rating = 3)::int AS r3, COUNT(*) FILTER (WHERE f.rating = 4)::int AS r4,
             COUNT(*) FILTER (WHERE f.rating = 5)::int AS r5
      FROM feedback f JOIN tokens t ON t.id = f."tokenId" WHERE ${scope}`;

    const s = summary ?? {};
    const finished = Number(s.completed ?? 0) + Number(s.noShows ?? 0);
    return {
      range: { from: from.toISOString(), to: to.toISOString(), timezone },
      summary: {
        joined: s.joined ?? 0,
        completed: s.completed ?? 0,
        noShows: s.noShows ?? 0,
        cancelled: s.cancelled ?? 0,
        active: s.active ?? 0,
        noShowRate: finished ? Number(s.noShows) / finished : null,
        avgWaitSec: num(s.avgWaitSec),
        p90WaitSec: num(s.p90WaitSec),
        avgServiceSec: num(s.avgServiceSec),
        estimateErrorSec: num(s.estimateErrorSec),
        estimateSamples: s.estimateSamples ?? 0,
        channels: { whatsapp: s.whatsapp ?? 0, web: s.web ?? 0, staff: s.staff ?? 0 },
      },
      heatmap,
      daily: daily.map((d) => ({ ...d, avgWaitSec: num(d.avgWaitSec), avgServiceSec: num(d.avgServiceSec) })),
      services: services.map((x) => ({ ...x, avgWaitSec: num(x.avgWaitSec), avgServiceSec: num(x.avgServiceSec) })),
      ratings: {
        count: ratings?.count ?? 0,
        average: ratings?.average === null || ratings?.average === undefined ? null : Number(Number(ratings.average).toFixed(2)),
        distribution: [1, 2, 3, 4, 5].map((r) => ({ rating: r, count: Number(ratings?.[`r${r}`] ?? 0) })),
      },
    };
  });
}
