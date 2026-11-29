import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { prisma } from "@tokenflow/db";
import { BUSINESS_TEMPLATES } from "@tokenflow/shared";
import { currentUser } from "../plugins/auth";
import { orgTypeSchema, patchOf } from "../lib/schemas";

const orgBody = z.object({ name: z.string().trim().min(2).max(100), type: orgTypeSchema });
const updateOrgBody = patchOf(orgBody);

export default async function orgRoutes(app: FastifyInstance) {
  /** Business templates for the onboarding wizard (public: shown before sign-up too). */
  app.get("/templates", async () => ({
    templates: Object.values(BUSINESS_TEMPLATES).map((t) => ({
      type: t.type,
      label: t.label,
      description: t.description,
      counterNoun: t.counterNoun,
      services: t.services.map((s) => ({ name: s.name, prefix: s.prefix, strategy: s.strategy, fields: s.fields })),
      counters: t.counters.map((c) => ({ name: c.name, capacity: c.capacity })),
    })),
  }));

  app.get("/org", { preHandler: app.authenticate }, async (req) => {
    const me = currentUser(req);
    const org = await prisma.organization.findUniqueOrThrow({
      where: { id: me.orgId },
      include: { _count: { select: { branches: true, users: true } } },
    });
    return { org };
  });

  app.patch("/org", { preHandler: [app.authenticate, app.requireRole("OWNER")] }, async (req) => {
    const me = currentUser(req);
    const data = updateOrgBody.parse(req.body);
    const org = await prisma.organization.update({ where: { id: me.orgId }, data });
    return { org };
  });
}
