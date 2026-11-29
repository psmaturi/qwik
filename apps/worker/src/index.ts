/**
 * Background worker (BullMQ):
 *   notifications  send WhatsApp messages with retries + exponential backoff
 *   timers         auto no-show after the grace period, then call the next token
 *   inbound        WhatsApp bot (one message at a time) + delivery receipts
 *   maintenance    daily data-retention job
 * Socket events go out through the Redis emitter, so screens update live even
 * when the change happened here and not in the API.
 */
import { Redis } from "ioredis";
import { Emitter } from "@socket.io/redis-emitter";
import { prisma } from "@qwik/db";
import { closeQueues, configureCore, createMessagingProvider, createPushSender, startWorkers } from "@qwik/core";

const env = process.env;
if (!env.REDIS_URL || !env.DATABASE_URL) {
  console.error("REDIS_URL and DATABASE_URL must be set");
  process.exit(1);
}

const log = {
  info: (obj: unknown, msg?: string) => console.log(JSON.stringify({ level: "info", time: new Date().toISOString(), msg, ...(obj as object) })),
  warn: (obj: unknown, msg?: string) => console.warn(JSON.stringify({ level: "warn", time: new Date().toISOString(), msg, ...(obj as object) })),
  error: (obj: unknown, msg?: string) => {
    const o = obj as { err?: Error };
    console.error(JSON.stringify({ level: "error", time: new Date().toISOString(), msg, ...(obj as object), err: o?.err ? { message: o.err.message, stack: o.err.stack } : undefined }));
  },
};

const connection = new Redis(env.REDIS_URL, { maxRetriesPerRequest: null });
const emitterClient = new Redis(env.REDIS_URL);
const messaging = createMessagingProvider(env, connection);

configureCore({
  redis: connection,
  broadcaster: new Emitter(emitterClient, { key: "tf:sio" }),
  messaging,
  push: createPushSender(env),
  webPublicUrl: env.WEB_PUBLIC_URL ?? "http://localhost:3100",
  defaultCountryCode: env.DEFAULT_COUNTRY_CODE ?? "91",
  queuePrefix: env.QUEUE_PREFIX ?? "tf",
  logger: log,
});

const workers = await startWorkers({
  connection,
  prefix: env.QUEUE_PREFIX ?? "tf",
  retentionDays: Number(env.RETENTION_DAYS ?? 90),
});
log.info({ messaging: messaging.name, push: Boolean(env.VAPID_PUBLIC_KEY), queues: workers.map((w) => w.name) }, "worker ready");

const shutdown = async (signal: string) => {
  log.info({ signal }, "worker shutting down");
  await Promise.allSettled(workers.map((w) => w.close()));
  await closeQueues();
  await Promise.allSettled([prisma.$disconnect(), connection.quit(), emitterClient.quit()]);
  process.exit(0);
};
process.on("SIGINT", () => void shutdown("SIGINT"));
process.on("SIGTERM", () => void shutdown("SIGTERM"));
