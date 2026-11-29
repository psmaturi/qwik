import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { prisma, type Role } from "@tokenflow/db";
import { currentUser, type AuthUser } from "../plugins/auth";
import { hashPassword } from "../lib/auth";
import { badRequest, conflict, forbidden, notFound } from "../lib/errors";
import { idParam, roleSchema } from "../lib/schemas";
import { getBranchFor } from "../lib/tenant";

const assignableRole = roleSchema.exclude(["OWNER"]);

const createUserBody = z.object({
  name: z.string().trim().min(1).max(100),
  email: z.email().trim().toLowerCase().max(200),
  password: z.string().min(8).max(128),
  role: assignableRole,
  branchId: z.string().min(1).nullish(),
});

const updateUserBody = z.object({
  name: z.string().trim().min(1).max(100).optional(),
  role: assignableRole.optional(),
  branchId: z.string().min(1).nullable().optional(),
  isActive: z.boolean().optional(),
  password: z.string().min(8).max(128).optional(),
});

const publicUser = {
  id: true,
  name: true,
  email: true,
  role: true,
  branchId: true,
  isActive: true,
  createdAt: true,
} as const;

/** OWNER manages MANAGER / STAFF / DISPLAY. MANAGER manages only STAFF / DISPLAY. */
function assertCanManage(me: AuthUser, targetRole: Role) {
  if (targetRole === "OWNER") throw forbidden("The owner account can't be changed here");
  if (me.role === "MANAGER" && targetRole === "MANAGER") throw forbidden("Managers can only manage staff and display accounts");
}

/** STAFF / DISPLAY must be pinned to a branch of this org. */
async function resolveBranch(me: AuthUser, role: Role, branchId: string | null | undefined) {
  if (role === "STAFF" || role === "DISPLAY") {
    if (!branchId) throw badRequest("Staff and display accounts need a branch");
  }
  if (branchId) await getBranchFor(me, branchId);
  return branchId ?? null;
}

export default async function userRoutes(app: FastifyInstance) {
  app.addHook("preHandler", app.authenticate);
  app.addHook("preHandler", app.requireRole("OWNER", "MANAGER"));

  app.get("/users", async (req) => {
    const me = currentUser(req);
    const users = await prisma.user.findMany({ where: { orgId: me.orgId }, select: publicUser, orderBy: { createdAt: "asc" } });
    return { users };
  });

  app.post("/users", async (req, reply) => {
    const me = currentUser(req);
    const body = createUserBody.parse(req.body);
    assertCanManage(me, body.role);
    const branchId = await resolveBranch(me, body.role, body.branchId);
    if (await prisma.user.findUnique({ where: { email: body.email }, select: { id: true } })) {
      throw conflict("An account with this email already exists");
    }
    const user = await prisma.user.create({
      data: {
        orgId: me.orgId,
        name: body.name,
        email: body.email,
        role: body.role,
        branchId,
        passwordHash: await hashPassword(body.password),
      },
      select: publicUser,
    });
    return reply.code(201).send({ user });
  });

  app.patch("/users/:id", async (req) => {
    const me = currentUser(req);
    const { id } = idParam.parse(req.params);
    const body = updateUserBody.parse(req.body);
    const target = await prisma.user.findFirst({ where: { id, orgId: me.orgId } });
    if (!target) throw notFound("User");
    if (target.id === me.id) throw forbidden("Use your profile settings to change your own account");
    assertCanManage(me, target.role);
    const role = body.role ?? target.role;
    assertCanManage(me, role);
    const branchId = await resolveBranch(me, role, body.branchId !== undefined ? body.branchId : target.branchId);

    const user = await prisma.$transaction(async (tx) => {
      const updated = await tx.user.update({
        where: { id },
        data: {
          name: body.name,
          role,
          branchId,
          isActive: body.isActive,
          ...(body.password ? { passwordHash: await hashPassword(body.password) } : {}),
        },
        select: publicUser,
      });
      // Deactivation or a password reset logs the user out everywhere.
      if (body.isActive === false || body.password) {
        await tx.session.updateMany({ where: { userId: id, revokedAt: null }, data: { revokedAt: new Date() } });
      }
      return updated;
    });
    return { user };
  });

  /** Soft delete: deactivate + revoke sessions (keeps audit history intact). */
  app.delete("/users/:id", async (req, reply) => {
    const me = currentUser(req);
    const { id } = idParam.parse(req.params);
    const target = await prisma.user.findFirst({ where: { id, orgId: me.orgId } });
    if (!target) throw notFound("User");
    if (target.id === me.id) throw forbidden("You can't remove your own account");
    assertCanManage(me, target.role);
    await prisma.$transaction([
      prisma.user.update({ where: { id }, data: { isActive: false } }),
      prisma.session.updateMany({ where: { userId: id, revokedAt: null }, data: { revokedAt: new Date() } }),
      prisma.counter.updateMany({ where: { assignedUserId: id }, data: { assignedUserId: null } }),
    ]);
    return reply.code(204).send();
  });
}
