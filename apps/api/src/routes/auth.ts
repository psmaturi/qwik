import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { z } from "zod";
import { prisma } from "@tokenflow/db";
import { config } from "../config";
import {
  burnPasswordCheck,
  hashPassword,
  hashRefreshToken,
  newRefreshToken,
  signAccessToken,
  verifyPassword,
} from "../lib/auth";
import { conflict, unauthorized } from "../lib/errors";
import { currentUser } from "../plugins/auth";

export const REFRESH_COOKIE = "tf_rt";
// "/" so the cookie also works when the web app proxies the API under /api.
const REFRESH_COOKIE_PATH = "/";
/** A rotated token replayed within this window is treated as a multi-tab race, not theft. */
const REUSE_GRACE_MS = 30_000;

const email = z.email().trim().toLowerCase().max(200);
const password = z.string().min(8, "Password must be at least 8 characters").max(128);

const registerBody = z.object({
  orgName: z.string().trim().min(2).max(100),
  orgType: z.enum(["CLINIC", "BANK", "SALON", "RESTAURANT", "HOTEL", "GOVERNMENT", "OTHER"]).default("OTHER"),
  name: z.string().trim().min(1).max(100),
  email,
  password,
});

const loginBody = z.object({ email, password: z.string().min(1).max(128) });

// Strict limits on credential endpoints (per IP), stored in Redis so they hold across API instances.
const authRateLimit = { rateLimit: { max: 10, timeWindow: "1 minute" } };

type SessionUser = { id: string; orgId: string; role: "OWNER" | "MANAGER" | "STAFF" | "DISPLAY"; branchId: string | null };

async function issueSession(req: FastifyRequest, reply: FastifyReply, user: SessionUser) {
  const { token, hash } = newRefreshToken();
  const expiresAt = new Date(Date.now() + config.JWT_REFRESH_TTL_DAYS * 86_400_000);
  await prisma.session.create({
    data: {
      userId: user.id,
      tokenHash: hash,
      expiresAt,
      userAgent: req.headers["user-agent"]?.slice(0, 300) ?? null,
      ip: req.ip,
    },
  });
  reply.setCookie(REFRESH_COOKIE, token, {
    httpOnly: true,
    secure: config.NODE_ENV === "production",
    sameSite: "lax",
    path: REFRESH_COOKIE_PATH,
    expires: expiresAt,
  });
  return signAccessToken({ sub: user.id, org: user.orgId, role: user.role, br: user.branchId });
}

async function loadProfile(userId: string) {
  return prisma.user.findUniqueOrThrow({
    where: { id: userId },
    select: {
      id: true,
      name: true,
      email: true,
      role: true,
      branchId: true,
      org: { select: { id: true, name: true, type: true, plan: true } },
    },
  });
}

export default async function authRoutes(app: FastifyInstance) {
  /** Business sign-up: creates the organization (tenant) and its OWNER account. */
  app.post("/auth/register", { config: authRateLimit }, async (req, reply) => {
    const body = registerBody.parse(req.body);
    const exists = await prisma.user.findUnique({ where: { email: body.email }, select: { id: true } });
    if (exists) throw conflict("An account with this email already exists");

    const passwordHash = await hashPassword(body.password);
    const user = await prisma.$transaction(async (tx) => {
      const org = await tx.organization.create({ data: { name: body.orgName, type: body.orgType } });
      return tx.user.create({
        data: { orgId: org.id, name: body.name, email: body.email, passwordHash, role: "OWNER" },
      });
    });

    const accessToken = await issueSession(req, reply, user);
    return reply.code(201).send({ accessToken, user: await loadProfile(user.id) });
  });

  app.post("/auth/login", { config: authRateLimit }, async (req, reply) => {
    const body = loginBody.parse(req.body);
    const user = await prisma.user.findUnique({ where: { email: body.email } });
    if (!user) {
      await burnPasswordCheck(body.password);
      throw unauthorized("Invalid email or password");
    }
    const ok = await verifyPassword(body.password, user.passwordHash);
    if (!ok || !user.isActive) throw unauthorized("Invalid email or password");

    const accessToken = await issueSession(req, reply, user);
    return { accessToken, user: await loadProfile(user.id) };
  });

  /** Rotates the refresh token. Reusing an already-rotated token revokes all the user's sessions. */
  app.post("/auth/refresh", { config: { rateLimit: { max: 60, timeWindow: "1 minute" } } }, async (req, reply) => {
    const presented = req.cookies[REFRESH_COOKIE];
    if (!presented) throw unauthorized("No session");

    const session = await prisma.session.findUnique({
      where: { tokenHash: hashRefreshToken(presented) },
      include: { user: true },
    });
    if (!session) throw unauthorized("Invalid session");

    if (session.revokedAt) {
      // Two tabs refreshing at the same moment both present the same token; the loser
      // arrives a few ms after rotation. That's not theft: refuse quietly (the browser
      // already holds the winner's new cookie, so the client's retry succeeds).
      if (Date.now() - session.revokedAt.getTime() < REUSE_GRACE_MS) {
        throw unauthorized("Session was just refreshed, retry");
      }
      // Token reuse = likely theft. Kill every session for this user.
      await prisma.session.updateMany({ where: { userId: session.userId, revokedAt: null }, data: { revokedAt: new Date() } });
      req.log.warn({ userId: session.userId }, "refresh token reuse detected; all sessions revoked");
      reply.clearCookie(REFRESH_COOKIE, { path: REFRESH_COOKIE_PATH });
      throw unauthorized("Session expired, please log in again");
    }
    if (session.expiresAt < new Date() || !session.user.isActive) {
      reply.clearCookie(REFRESH_COOKIE, { path: REFRESH_COOKIE_PATH });
      throw unauthorized("Session expired, please log in again");
    }

    // Atomic revoke: if two refreshes race with the same token, only one wins.
    const { count } = await prisma.session.updateMany({
      where: { id: session.id, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    if (count === 0) throw unauthorized("Session already used");

    const accessToken = await issueSession(req, reply, session.user);
    return { accessToken, user: await loadProfile(session.userId) };
  });

  app.post("/auth/logout", async (req, reply) => {
    const presented = req.cookies[REFRESH_COOKIE];
    if (presented) {
      await prisma.session.updateMany({
        where: { tokenHash: hashRefreshToken(presented), revokedAt: null },
        data: { revokedAt: new Date() },
      });
    }
    reply.clearCookie(REFRESH_COOKIE, { path: REFRESH_COOKIE_PATH });
    return reply.code(204).send();
  });

  app.get("/auth/me", { preHandler: app.authenticate }, async (req) => {
    return { user: await loadProfile(currentUser(req).id) };
  });

  const changePasswordBody = z.object({ currentPassword: z.string().min(1), newPassword: password });

  app.post("/auth/change-password", { preHandler: app.authenticate, config: authRateLimit }, async (req, reply) => {
    const me = currentUser(req);
    const body = changePasswordBody.parse(req.body);
    const user = await prisma.user.findUniqueOrThrow({ where: { id: me.id } });
    if (!(await verifyPassword(body.currentPassword, user.passwordHash))) throw unauthorized("Current password is wrong");
    await prisma.$transaction([
      prisma.user.update({ where: { id: me.id }, data: { passwordHash: await hashPassword(body.newPassword) } }),
      // Log out everywhere else.
      prisma.session.updateMany({ where: { userId: me.id, revokedAt: null }, data: { revokedAt: new Date() } }),
    ]);
    const accessToken = await issueSession(req, reply, user);
    return { accessToken };
  });
}
