/**
 * Public (customer) endpoints: no login. Protected by rate limits, random
 * unguessable token slugs, and never exposing other customers' data.
 */
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { prisma } from "@qwik/db";
import { applyAction, displayView, getBranchSnapshot, getPublicTokenStatus, isAllowedPushEndpoint, joinQueue, leaveFeedback, savePushSubscription } from "@qwik/core";
import { normalizePhone, normalizeShortCode } from "@qwik/shared";
import { config } from "../config";
import { AppError, notFound } from "../lib/errors";
import { joinLinks, qrSvg } from "../lib/qr";
import { redis } from "../lib/redis";

const codeParam = z.object({ shortCode: z.string().min(3).max(20) });
const slugParam = z.object({ slug: z.string().min(10).max(64) });
const actionParam = z.object({ slug: z.string().min(10).max(64), action: z.enum(["cancel", "late", "rejoin"]) });

const joinBody = z.object({
  serviceId: z.string().min(1).max(40),
  name: z.string().trim().max(100).nullish(),
  phone: z.string().trim().max(20).nullish(),
  fields: z.record(z.string(), z.unknown()).default({}),
});

const feedbackBody = z.object({ rating: z.number().int().min(1).max(5), comment: z.string().trim().max(1000).nullish() });

async function branchByCode(raw: string) {
  const branch = await prisma.branch.findUnique({ where: { shortCode: normalizeShortCode(raw) } });
  if (!branch) throw notFound("Branch");
  return branch;
}

/** Extra limit per phone number (on top of per-IP): stops one number flooding a queue. */
async function limitPhone(phone: string) {
  const key = `tf:rl:join-phone:${phone}`;
  const n = await redis.incr(key);
  if (n === 1) await redis.expire(key, 600);
  if (n > 5) throw new AppError(429, "RATE_LIMITED", "Too many attempts from this number. Please wait a few minutes.");
}

export default async function publicRoutes(app: FastifyInstance) {
  app.get("/public/b/:shortCode", async (req) => {
    const { shortCode } = codeParam.parse(req.params);
    const branch = await branchByCode(shortCode);
    const snap = (await getBranchSnapshot(branch.id))!;
    const links = joinLinks(branch.shortCode);
    return {
      branch: {
        name: branch.name,
        orgName: snap.branch.orgName,
        address: branch.address,
        shortCode: branch.shortCode,
        isOpen: branch.isOpen,
        openHours: branch.openHours,
      },
      whatsappUrl: links.whatsappUrl,
      services: snap.services.map((s) => ({
        id: s.id,
        name: s.name,
        description: s.description,
        prefix: s.prefix,
        waitingCount: s.waitingCount,
        openCounters: s.openCounters,
        estimate: s.newJoinerEstimate,
        fieldsSchema: s.fieldsSchema,
        full: s.maxQueue !== null && s.waitingCount >= s.maxQueue,
      })),
    };
  });

  /** Join via the web page (fallback for customers without WhatsApp). */
  app.post("/public/b/:shortCode/tokens", { config: { rateLimit: { max: 6, timeWindow: "1 minute" } } }, async (req, reply) => {
    const { shortCode } = codeParam.parse(req.params);
    const branch = await branchByCode(shortCode);
    const body = joinBody.parse(req.body);
    const service = await prisma.service.findFirst({ where: { id: body.serviceId, branchId: branch.id }, select: { id: true } });
    if (!service) throw notFound("Service");
    if (body.phone) {
      const p = normalizePhone(body.phone, config.DEFAULT_COUNTRY_CODE);
      if (p) await limitPhone(p);
    }
    const { token, created } = await joinQueue({
      serviceId: service.id,
      channel: "WEB",
      name: body.name,
      phone: body.phone,
      fields: { ...(body.name ? { name: body.name } : {}), ...body.fields },
      actor: { type: "CUSTOMER" },
    });
    return reply.code(created ? 201 : 200).send({ slug: token.publicSlug, displayCode: token.displayCode, created });
  });

  app.get("/public/t/:slug", { config: { rateLimit: { max: 120, timeWindow: "1 minute" } } }, async (req) => {
    const { slug } = slugParam.parse(req.params);
    const status = await getPublicTokenStatus(slug);
    if (!status) throw notFound("Token");
    return status;
  });

  app.post("/public/t/:slug/:action", { config: { rateLimit: { max: 10, timeWindow: "1 minute" } } }, async (req) => {
    const { slug, action } = actionParam.parse(req.params);
    const token = await prisma.token.findUnique({ where: { publicSlug: slug }, select: { id: true, customerId: true } });
    if (!token) throw notFound("Token");
    await applyAction(token.id, action, { type: "CUSTOMER", id: token.customerId });
    return getPublicTokenStatus(slug);
  });

  app.post("/public/t/:slug/feedback", { config: { rateLimit: { max: 5, timeWindow: "1 minute" } } }, async (req, reply) => {
    const { slug } = slugParam.parse(req.params);
    const body = feedbackBody.parse(req.body);
    const token = await prisma.token.findUnique({ where: { publicSlug: slug }, select: { id: true } });
    if (!token) throw notFound("Token");
    await leaveFeedback(token.id, body.rating, body.comment);
    return reply.code(201).send({ ok: true });
  });

  // ---- Browser push notifications ----

  app.get("/public/push/key", async (_req, reply) => {
    if (!config.VAPID_PUBLIC_KEY || !config.VAPID_PRIVATE_KEY) {
      return reply.code(404).send({ error: { code: "PUSH_DISABLED", message: "Push notifications are not set up on this server" } });
    }
    return { publicKey: config.VAPID_PUBLIC_KEY };
  });

  const pushBody = z.object({
    endpoint: z.url().max(1000),
    keys: z.object({ p256dh: z.string().min(20).max(200), auth: z.string().min(8).max(100) }),
  });

  /** The status page asks to be notified for this token. */
  app.post("/public/t/:slug/push", { config: { rateLimit: { max: 10, timeWindow: "1 minute" } } }, async (req, reply) => {
    const { slug } = slugParam.parse(req.params);
    const sub = pushBody.parse(req.body);
    // SSRF guard: we will POST to this URL, so only real browser push services are allowed.
    if (!isAllowedPushEndpoint(sub.endpoint)) throw new AppError(400, "INVALID_PUSH_ENDPOINT", "That isn't a browser push service address");
    const token = await prisma.token.findUnique({ where: { publicSlug: slug }, select: { id: true, status: true } });
    if (!token) throw notFound("Token");
    if (token.status === "COMPLETED" || token.status === "CANCELLED") {
      throw new AppError(409, "TOKEN_FINISHED", "This visit is already finished");
    }
    const count = await prisma.pushSubscription.count({ where: { tokenId: token.id } });
    if (count >= 5) throw new AppError(409, "TOO_MANY_DEVICES", "Notifications are already on for 5 devices");
    await savePushSubscription(token.id, sub, req.headers["user-agent"]);
    return reply.code(201).send({ ok: true });
  });

  app.delete("/public/t/:slug/push", async (req, reply) => {
    const { slug } = slugParam.parse(req.params);
    const { endpoint } = z.object({ endpoint: z.string().max(1000) }).parse(req.body);
    const token = await prisma.token.findUnique({ where: { publicSlug: slug }, select: { id: true } });
    if (!token) throw notFound("Token");
    await prisma.pushSubscription.deleteMany({ where: { tokenId: token.id, endpoint } });
    return reply.code(204).send();
  });

  /** Public QR (for the TV screen / join page). Encodes only the branch's public join link. */
  app.get("/public/b/:shortCode/qr.svg", async (req, reply) => {
    const { shortCode } = codeParam.parse(req.params);
    const branch = await branchByCode(shortCode);
    reply.header("cache-control", "public, max-age=300");
    return reply.type("image/svg+xml").send(await qrSvg(joinLinks(branch.shortCode).qrTarget, 512));
  });

  /** TV display data — token codes and counter names only (never names or phones). */
  app.get("/public/b/:shortCode/display", async (req) => {
    const { shortCode } = codeParam.parse(req.params);
    const branch = await branchByCode(shortCode);
    return displayView((await getBranchSnapshot(branch.id))!);
  });
}
