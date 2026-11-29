import type { FastifyInstance } from "fastify";
import { prisma } from "@tokenflow/db";
import { currentUser } from "../plugins/auth";
import { conflict, forbidden } from "../lib/errors";
import { branchIdParam, counterBody, idParam, updateCounterBody } from "../lib/schemas";
import { assertServicesInBranch, assertUserInOrg, getBranchFor, getCounterFor } from "../lib/tenant";

const withServiceIds = <T extends { services: { serviceId: string }[] }>({ services, ...c }: T) => ({
  ...c,
  serviceIds: services.map((s) => s.serviceId),
});

export default async function counterRoutes(app: FastifyInstance) {
  app.addHook("preHandler", app.authenticate);
  const managers = app.requireRole("OWNER", "MANAGER");

  app.get("/branches/:branchId/counters", async (req) => {
    const me = currentUser(req);
    const { branchId } = branchIdParam.parse(req.params);
    await getBranchFor(me, branchId);
    const counters = await prisma.counter.findMany({
      where: { branchId, orgId: me.orgId },
      orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
      include: { services: { select: { serviceId: true } }, assignedUser: { select: { id: true, name: true } } },
    });
    return { counters: counters.map(withServiceIds) };
  });

  app.post("/branches/:branchId/counters", { preHandler: managers }, async (req, reply) => {
    const me = currentUser(req);
    const { branchId } = branchIdParam.parse(req.params);
    await getBranchFor(me, branchId);
    const { serviceIds, assignedUserId, ...data } = counterBody.parse(req.body);
    await assertServicesInBranch(me.orgId, branchId, serviceIds);
    if (assignedUserId) await assertUserInOrg(me.orgId, assignedUserId, branchId);
    const counter = await prisma.counter.create({
      data: {
        ...data,
        orgId: me.orgId,
        branchId,
        assignedUserId: assignedUserId ?? null,
        services: { create: [...new Set(serviceIds)].map((serviceId) => ({ serviceId })) },
      },
      include: { services: { select: { serviceId: true } } },
    });
    return reply.code(201).send({ counter: withServiceIds(counter) });
  });

  /** OWNER / MANAGER edit everything; STAFF may only open / pause / close counters in their branch. */
  app.patch("/counters/:id", async (req) => {
    const me = currentUser(req);
    const { id } = idParam.parse(req.params);
    const existing = await getCounterFor(me, id);
    const body = updateCounterBody.parse(req.body);

    if (me.role === "DISPLAY") throw forbidden("Display accounts are read-only");
    if (me.role === "STAFF") {
      const extra = Object.keys(body).filter((k) => k !== "status");
      if (extra.length) throw forbidden(`Staff can only change counter status (not: ${extra.join(", ")})`);
    }

    const { serviceIds, assignedUserId, ...data } = body;
    if (serviceIds) await assertServicesInBranch(me.orgId, existing.branchId, serviceIds);
    if (assignedUserId) await assertUserInOrg(me.orgId, assignedUserId, existing.branchId);

    const counter = await prisma.$transaction(async (tx) => {
      if (serviceIds) {
        await tx.counterService.deleteMany({ where: { counterId: id } });
        await tx.counterService.createMany({ data: [...new Set(serviceIds)].map((serviceId) => ({ counterId: id, serviceId })) });
      }
      return tx.counter.update({
        where: { id },
        data: { ...data, ...(assignedUserId !== undefined ? { assignedUserId } : {}) },
        include: { services: { select: { serviceId: true } } },
      });
    });
    return { counter: withServiceIds(counter) };
  });

  app.delete("/counters/:id", { preHandler: managers }, async (req, reply) => {
    const me = currentUser(req);
    const { id } = idParam.parse(req.params);
    await getCounterFor(me, id);
    const busy = await prisma.token.count({ where: { counterId: id, status: { in: ["CALLED", "SERVING"] } } });
    if (busy > 0) throw conflict("This counter is serving a customer right now. Finish that first.");
    await prisma.counter.delete({ where: { id } });
    return reply.code(204).send();
  });
}
