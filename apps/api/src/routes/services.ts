import type { FastifyInstance } from "fastify";
import { prisma, type Prisma } from "@tokenflow/db";
import { currentUser } from "../plugins/auth";
import { conflict } from "../lib/errors";
import { branchIdParam, idParam, serviceBody, updateServiceBody } from "../lib/schemas";
import { getBranchFor, getServiceFor } from "../lib/tenant";

async function assertPrefixFree(branchId: string, prefix: string, exceptId?: string) {
  const taken = await prisma.service.findFirst({
    where: { branchId, prefix, ...(exceptId ? { id: { not: exceptId } } : {}) },
    select: { name: true },
  });
  if (taken) throw conflict(`Prefix "${prefix}" is already used by "${taken.name}" in this branch`);
}

export default async function serviceRoutes(app: FastifyInstance) {
  app.addHook("preHandler", app.authenticate);
  const managers = app.requireRole("OWNER", "MANAGER");

  app.get("/branches/:branchId/services", async (req) => {
    const me = currentUser(req);
    const { branchId } = branchIdParam.parse(req.params);
    await getBranchFor(me, branchId);
    const services = await prisma.service.findMany({
      where: { branchId, orgId: me.orgId },
      orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
      include: { counters: { select: { counterId: true } } },
    });
    return {
      services: services.map(({ counters, ...s }) => ({ ...s, counterIds: counters.map((c) => c.counterId) })),
    };
  });

  app.post("/branches/:branchId/services", { preHandler: managers }, async (req, reply) => {
    const me = currentUser(req);
    const { branchId } = branchIdParam.parse(req.params);
    await getBranchFor(me, branchId);
    const body = serviceBody.parse(req.body);
    await assertPrefixFree(branchId, body.prefix);
    const service = await prisma.service.create({
      data: { ...body, fieldsSchema: body.fieldsSchema as Prisma.InputJsonValue, orgId: me.orgId, branchId },
    });
    return reply.code(201).send({ service });
  });

  app.get("/services/:id", async (req) => {
    const me = currentUser(req);
    const { id } = idParam.parse(req.params);
    return { service: await getServiceFor(me, id) };
  });

  app.patch("/services/:id", { preHandler: managers }, async (req) => {
    const me = currentUser(req);
    const { id } = idParam.parse(req.params);
    const existing = await getServiceFor(me, id);
    const body = updateServiceBody.parse(req.body);
    if (body.prefix && body.prefix !== existing.prefix) await assertPrefixFree(existing.branchId, body.prefix, id);
    const { fieldsSchema, ...rest } = body;
    const service = await prisma.service.update({
      where: { id },
      data: { ...rest, ...(fieldsSchema ? { fieldsSchema: fieldsSchema as Prisma.InputJsonValue } : {}) },
    });
    return { service };
  });

  /**
   * Services with history are deactivated (kept for analytics); unused ones are deleted.
   * Refuses while people are still waiting in the queue.
   */
  app.delete("/services/:id", { preHandler: managers }, async (req, reply) => {
    const me = currentUser(req);
    const { id } = idParam.parse(req.params);
    await getServiceFor(me, id);
    const active = await prisma.token.count({ where: { serviceId: id, status: { in: ["WAITING", "CALLED", "SERVING"] } } });
    if (active > 0) throw conflict(`${active} customer(s) are still in this queue. Serve or cancel them first.`);
    const history = await prisma.token.count({ where: { serviceId: id } });
    if (history > 0) {
      const service = await prisma.service.update({ where: { id }, data: { isActive: false } });
      return { service, deactivated: true };
    }
    await prisma.service.delete({ where: { id } });
    return reply.code(204).send();
  });
}
