import { randomUUID } from "node:crypto";
import Fastify, { type FastifyInstance } from "fastify";
import cookie from "@fastify/cookie";
import cors from "@fastify/cors";
import helmet from "@fastify/helmet";
import rateLimit from "@fastify/rate-limit";
import { prisma } from "@qwik/db";
import { closeQueues, configureCore, createMessagingProvider, createPushSender } from "@qwik/core";
import { config, corsOrigins, devToolsEnabled } from "./config";
import { registerErrorHandler } from "./lib/errors";
import { redis } from "./lib/redis";
import authPlugin from "./plugins/auth";
import { attachRealtime } from "./realtime";
import analyticsRoutes from "./routes/analytics";
import authRoutes from "./routes/auth";
import branchRoutes from "./routes/branches";
import counterRoutes from "./routes/counters";
import devRoutes from "./routes/dev";
import orgRoutes from "./routes/org";
import publicRoutes from "./routes/public";
import queueRoutes from "./routes/queue";
import serviceRoutes from "./routes/services";
import userRoutes from "./routes/users";
import webhookRoutes from "./routes/webhooks";

export interface BuildOptions {
  /** Attach the Socket.io server (on by default). */
  realtime?: boolean;
}

export async function buildApp(opts: BuildOptions = {}): Promise<FastifyInstance> {
  const app = Fastify({
    logger:
      config.NODE_ENV === "development"
        ? { level: "info", transport: { target: "pino-pretty", options: { translateTime: "HH:MM:ss", ignore: "pid,hostname" } } }
        : { level: config.NODE_ENV === "test" ? "silent" : "info" },
    // A request ID that follows a request (and a webhook) through the logs.
    genReqId: (req) => (req.headers["x-request-id"] as string | undefined) ?? randomUUID(),
    requestIdHeader: "x-request-id",
    trustProxy: true,
  });

  configureCore({
    redis,
    broadcaster: null,
    messaging: createMessagingProvider(process.env, redis),
    push: createPushSender(process.env),
    webPublicUrl: config.WEB_PUBLIC_URL,
    defaultCountryCode: config.DEFAULT_COUNTRY_CODE,
    queuePrefix: config.QUEUE_PREFIX,
    logger: app.log,
  });

  registerErrorHandler(app);

  await app.register(helmet, { global: true, crossOriginResourcePolicy: { policy: "same-site" } });
  await app.register(cors, { origin: corsOrigins, credentials: true, methods: ["GET", "POST", "PATCH", "PUT", "DELETE", "OPTIONS"] });
  await app.register(cookie);
  // Global default is generous; credential and public join endpoints set stricter per-route limits.
  await app.register(rateLimit, {
    global: true,
    max: 300,
    timeWindow: "1 minute",
    redis,
    nameSpace: "tf:rl:",
    skipOnError: true,
    allowList: () => config.NODE_ENV === "test",
  });
  await app.register(authPlugin);

  app.addHook("onSend", async (req, reply) => {
    reply.header("x-request-id", req.id);
  });

  app.get("/health", { config: { rateLimit: false } }, async (_req, reply) => {
    const [db, cache] = await Promise.allSettled([prisma.$queryRaw`SELECT 1`, redis.ping()]);
    const ok = db.status === "fulfilled" && cache.status === "fulfilled";
    return reply.code(ok ? 200 : 503).send({
      status: ok ? "ok" : "degraded",
      postgres: db.status === "fulfilled" ? "up" : "down",
      redis: cache.status === "fulfilled" ? "up" : "down",
      time: new Date().toISOString(),
    });
  });

  await app.register(authRoutes);
  await app.register(orgRoutes);
  await app.register(branchRoutes);
  await app.register(serviceRoutes);
  await app.register(counterRoutes);
  await app.register(userRoutes);
  await app.register(queueRoutes);
  await app.register(publicRoutes);
  await app.register(analyticsRoutes);
  await app.register(webhookRoutes);
  if (devToolsEnabled) await app.register(devRoutes);

  if (opts.realtime !== false) attachRealtime(app);
  app.addHook("onClose", async () => {
    await closeQueues();
  });

  return app;
}
