import fp from "fastify-plugin";
import type { FastifyReply, FastifyRequest } from "fastify";
import { prisma, type Role } from "@tokenflow/db";
import { verifyAccessToken } from "../lib/auth";
import { forbidden, unauthorized } from "../lib/errors";

export interface AuthUser {
  id: string;
  orgId: string;
  role: Role;
  /** Set for STAFF / DISPLAY users: they may only touch this branch. */
  branchId: string | null;
  name: string;
  email: string;
}

declare module "fastify" {
  interface FastifyRequest {
    user?: AuthUser;
  }
  interface FastifyInstance {
    authenticate: (req: FastifyRequest, reply: FastifyReply) => Promise<void>;
    requireRole: (...roles: Role[]) => (req: FastifyRequest, reply: FastifyReply) => Promise<void>;
  }
}

/** Returns the authenticated user or throws 401. Use inside handlers after `authenticate`. */
export function currentUser(req: FastifyRequest): AuthUser {
  if (!req.user) throw unauthorized();
  return req.user;
}

/** STAFF / DISPLAY users are pinned to one branch; OWNER / MANAGER see the whole org. */
export function assertBranchAccess(user: AuthUser, branchId: string) {
  if ((user.role === "STAFF" || user.role === "DISPLAY") && user.branchId !== branchId) {
    throw forbidden("You can only access your own branch");
  }
}

export default fp(async (app) => {
  app.decorate("authenticate", async (req: FastifyRequest) => {
    const header = req.headers.authorization;
    if (!header?.startsWith("Bearer ")) throw unauthorized();
    let claims;
    try {
      claims = await verifyAccessToken(header.slice(7));
    } catch {
      throw unauthorized("Invalid or expired access token");
    }
    // Re-check the user on every request so deactivation / role changes apply immediately.
    const user = await prisma.user.findUnique({
      where: { id: claims.sub },
      select: { id: true, orgId: true, role: true, branchId: true, name: true, email: true, isActive: true },
    });
    if (!user || !user.isActive || user.orgId !== claims.org) throw unauthorized("Account is not active");
    req.user = { id: user.id, orgId: user.orgId, role: user.role, branchId: user.branchId, name: user.name, email: user.email };
  });

  app.decorate("requireRole", (...roles: Role[]) => async (req: FastifyRequest) => {
    const user = currentUser(req);
    if (!roles.includes(user.role)) throw forbidden(`Requires role: ${roles.join(" or ")}`);
  });
});
