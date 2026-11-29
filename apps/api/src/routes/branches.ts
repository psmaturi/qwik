import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { prisma } from "@tokenflow/db";
import { currentUser } from "../plugins/auth";
import { conflict } from "../lib/errors";
import { createBranchBody, idParam, updateBranchBody } from "../lib/schemas";
import { getBranchFor } from "../lib/tenant";
import { joinLinks, qrDataUrl, qrPng, qrSvg } from "../lib/qr";
import { createBranch, withUniqueShortCode } from "../services/branches";

const qrQuery = z.object({
  format: z.enum(["png", "svg"]).default("png"),
  size: z.coerce.number().int().min(128).max(2048).default(1024),
  // stringbool: "false" -> false (z.coerce.boolean would turn "false" into true)
  download: z.stringbool().default(false),
});

export default async function branchRoutes(app: FastifyInstance) {
  app.addHook("preHandler", app.authenticate);
  const managers = app.requireRole("OWNER", "MANAGER");
  const ownerOnly = app.requireRole("OWNER");

  /** OWNER / MANAGER see every branch; STAFF / DISPLAY only their own. */
  app.get("/branches", async (req) => {
    const me = currentUser(req);
    const pinned = me.role === "STAFF" || me.role === "DISPLAY";
    const branches = await prisma.branch.findMany({
      where: { orgId: me.orgId, ...(pinned ? { id: me.branchId ?? "__none__" } : {}) },
      orderBy: { createdAt: "asc" },
      include: { _count: { select: { services: true, counters: true } } },
    });
    return { branches: branches.map((b) => ({ ...b, links: joinLinks(b.shortCode) })) };
  });

  app.post("/branches", { preHandler: ownerOnly }, async (req, reply) => {
    const me = currentUser(req);
    const body = createBranchBody.parse(req.body);
    const branch = await createBranch(me.orgId, body);
    return reply.code(201).send({ branch: { ...branch, links: joinLinks(branch.shortCode) } });
  });

  /** Full configuration of one branch: details + services + counters (with the services they serve). */
  app.get("/branches/:id", async (req) => {
    const me = currentUser(req);
    const { id } = idParam.parse(req.params);
    await getBranchFor(me, id);
    const branch = await prisma.branch.findUniqueOrThrow({
      where: { id },
      include: {
        services: { orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }] },
        counters: {
          orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
          include: {
            services: { select: { serviceId: true } },
            assignedUser: { select: { id: true, name: true } },
          },
        },
      },
    });
    return {
      branch: {
        ...branch,
        counters: branch.counters.map(({ services, ...c }) => ({ ...c, serviceIds: services.map((s) => s.serviceId) })),
        links: joinLinks(branch.shortCode),
      },
    };
  });

  /** Update business details shown to customers. The QR code does NOT change. */
  app.patch("/branches/:id", { preHandler: managers }, async (req) => {
    const me = currentUser(req);
    const { id } = idParam.parse(req.params);
    await getBranchFor(me, id);
    const data = updateBranchBody.parse(req.body);
    const branch = await prisma.branch.update({ where: { id }, data });
    return { branch: { ...branch, links: joinLinks(branch.shortCode) } };
  });

  app.delete("/branches/:id", { preHandler: ownerOnly }, async (req, reply) => {
    const me = currentUser(req);
    const { id } = idParam.parse(req.params);
    await getBranchFor(me, id);
    const active = await prisma.token.count({ where: { branchId: id, status: { in: ["WAITING", "CALLED", "SERVING"] } } });
    if (active > 0) throw conflict(`This branch still has ${active} active token(s). Close the queue first.`);
    await prisma.branch.delete({ where: { id } });
    return reply.code(204).send();
  });

  /**
   * Issue a new short code. Old QR posters STOP working — only for when a poster
   * was misused or leaked. Normal detail edits never need this.
   */
  app.post("/branches/:id/regenerate-code", { preHandler: ownerOnly }, async (req) => {
    const me = currentUser(req);
    const { id } = idParam.parse(req.params);
    await getBranchFor(me, id);
    const branch = await withUniqueShortCode((shortCode) => prisma.branch.update({ where: { id }, data: { shortCode } }));
    return { branch: { ...branch, links: joinLinks(branch.shortCode) } };
  });

  /** QR image (PNG or SVG) for printing. */
  app.get("/branches/:id/qr", async (req, reply) => {
    const me = currentUser(req);
    const { id } = idParam.parse(req.params);
    const q = qrQuery.parse(req.query);
    const branch = await getBranchFor(me, id);
    const { qrTarget } = joinLinks(branch.shortCode);
    const filename = `tokenflow-${branch.shortCode}.${q.format}`;
    if (q.download) reply.header("content-disposition", `attachment; filename="${filename}"`);
    reply.header("cache-control", "private, max-age=300");
    if (q.format === "svg") return reply.type("image/svg+xml").send(await qrSvg(qrTarget, q.size));
    return reply.type("image/png").send(await qrPng(qrTarget, q.size));
  });

  /** Everything the admin UI needs to show / print the poster in one call. */
  app.get("/branches/:id/qr-info", async (req) => {
    const me = currentUser(req);
    const { id } = idParam.parse(req.params);
    const branch = await getBranchFor(me, id);
    const org = await prisma.organization.findUniqueOrThrow({ where: { id: me.orgId }, select: { name: true } });
    const links = joinLinks(branch.shortCode);
    return {
      orgName: org.name,
      branchName: branch.name,
      address: branch.address,
      ...links,
      qrDataUrl: await qrDataUrl(links.qrTarget, 512),
    };
  });
}
