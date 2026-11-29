import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { prisma } from "@tokenflow/db";
import { applyAction, callNext, callToken, getBranchSnapshot, joinQueue, setPriority, staffView, type TransitionAction } from "@tokenflow/core";
import { assertBranchAccess, currentUser, type AuthUser } from "../plugins/auth";
import { forbidden, notFound } from "../lib/errors";
import { idParam } from "../lib/schemas";
import { getBranchFor, getCounterFor, getServiceFor } from "../lib/tenant";

const ACTION_ROUTES: Record<string, TransitionAction> = {
  recall: "recall",
  start: "start",
  complete: "complete",
  "no-show": "noShow",
  skip: "skip",
  restore: "restore",
  cancel: "cancel",
  rejoin: "rejoin",
};

const actionParams = z.object({ id: z.string().min(1).max(40), action: z.enum(Object.keys(ACTION_ROUTES) as [string, ...string[]]) });
const callParams = z.object({ id: z.string().min(1).max(40), tokenId: z.string().min(1).max(40) });

const walkInBody = z.object({
  name: z.string().trim().max(100).nullish(),
  phone: z.string().trim().max(20).nullish(),
  fields: z.record(z.string(), z.unknown()).default({}),
  priority: z.number().int().min(0).max(9).default(0),
});

async function getTokenFor(user: AuthUser, tokenId: string) {
  const token = await prisma.token.findFirst({ where: { id: tokenId, orgId: user.orgId } });
  if (!token) throw notFound("Token");
  assertBranchAccess(user, token.branchId);
  return token;
}

function assertOperator(user: AuthUser) {
  if (user.role === "DISPLAY") throw forbidden("Display accounts are read-only");
}

const staffActor = (u: AuthUser) => ({ type: "STAFF" as const, id: u.id });

export default async function queueRoutes(app: FastifyInstance) {
  app.addHook("preHandler", app.authenticate);

  /** Live queue for the staff dashboard (same payload the socket pushes). */
  app.get("/branches/:id/queue", async (req) => {
    const me = currentUser(req);
    const { id } = idParam.parse(req.params);
    await getBranchFor(me, id);
    const snap = await getBranchSnapshot(id);
    return staffView(snap!);
  });

  app.post("/counters/:id/call-next", async (req, reply) => {
    const me = currentUser(req);
    assertOperator(me);
    const { id } = idParam.parse(req.params);
    await getCounterFor(me, id);
    const token = await callNext(id, staffActor(me));
    if (!token) return reply.code(200).send({ token: null, message: "Nobody is waiting for this counter" });
    return { token };
  });

  app.post("/counters/:id/call/:tokenId", async (req) => {
    const me = currentUser(req);
    assertOperator(me);
    const { id, tokenId } = callParams.parse(req.params);
    const counter = await getCounterFor(me, id);
    const token = await getTokenFor(me, tokenId);
    if (token.branchId !== counter.branchId) throw notFound("Token");
    return { token: await callToken(tokenId, id, staffActor(me)) };
  });

  app.post("/tokens/:id/:action", async (req) => {
    const me = currentUser(req);
    assertOperator(me);
    const { id, action } = actionParams.parse(req.params);
    await getTokenFor(me, id);
    const { token } = await applyAction(id, ACTION_ROUTES[action]!, staffActor(me));
    return { token };
  });

  app.patch("/tokens/:id/priority", async (req) => {
    const me = currentUser(req);
    assertOperator(me);
    const { id } = idParam.parse(req.params);
    const { priority } = z.object({ priority: z.number().int().min(0).max(9) }).parse(req.body);
    await getTokenFor(me, id);
    return { token: await setPriority(id, priority, staffActor(me)) };
  });

  /** Token detail with its full audit trail. */
  app.get("/tokens/:id", async (req) => {
    const me = currentUser(req);
    const { id } = idParam.parse(req.params);
    await getTokenFor(me, id);
    const token = await prisma.token.findUniqueOrThrow({
      where: { id },
      include: {
        service: { select: { name: true } },
        counter: { select: { name: true } },
        customer: { select: { name: true, phone: true } },
        events: { orderBy: { createdAt: "asc" } },
        notifications: { orderBy: { createdAt: "asc" }, select: { type: true, status: true, error: true, createdAt: true } },
        feedback: true,
      },
    });
    const { publicSlug: _slug, ...rest } = token;
    return { token: rest };
  });

  /** Staff adds a walk-in customer (no phone / no WhatsApp needed). */
  app.post("/services/:id/tokens", async (req, reply) => {
    const me = currentUser(req);
    assertOperator(me);
    const { id } = idParam.parse(req.params);
    await getServiceFor(me, id);
    const body = walkInBody.parse(req.body);
    const { token, created } = await joinQueue({
      serviceId: id,
      channel: "STAFF",
      name: body.name,
      phone: body.phone,
      fields: { ...(body.name ? { name: body.name } : {}), ...body.fields },
      priority: body.priority,
      actor: staffActor(me),
      allowClosed: true,
    });
    const { publicSlug, ...rest } = token;
    // Staff get the status link to hand over (printed slip / SMS by hand).
    return reply.code(created ? 201 : 200).send({ token: rest, created, statusPath: `/t/${publicSlug}` });
  });
}
