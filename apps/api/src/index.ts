import type { Worker } from "bullmq";
import { prisma } from "@qwik/db";
import { closeQueues, startWorkers } from "@qwik/core";
import { buildApp } from "./app";
import { config } from "./config";
import { redis } from "./lib/redis";

const app = await buildApp();
let workers: Worker[] = [];

const shutdown = async (signal: string) => {
  app.log.info({ signal }, "shutting down");
  await Promise.allSettled(workers.map((w) => w.close()));
  await app.close();
  await closeQueues();
  await Promise.allSettled([prisma.$disconnect(), redis.quit()]);
  process.exit(0);
};
process.on("SIGINT", () => void shutdown("SIGINT"));
process.on("SIGTERM", () => void shutdown("SIGTERM"));

try {
  await app.listen({ port: config.API_PORT, host: "0.0.0.0" });
  if (config.RUN_WORKERS) {
    // Single-process mode: job processors share this process (sockets broadcast directly).
    workers = await startWorkers({ connection: redis, prefix: config.QUEUE_PREFIX, retentionDays: config.RETENTION_DAYS });
    app.log.info({ queues: workers.map((w) => w.name) }, "workers running inside the API process");
  }
} catch (err) {
  app.log.error(err);
  process.exit(1);
}
