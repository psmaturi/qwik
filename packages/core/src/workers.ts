/**
 * BullMQ processors. The worker app runs these; tests can run them in-process.
 */
import { UnrecoverableError, Worker, type Job } from "bullmq";
import type { Redis } from "ioredis";
import { handleInbound } from "./bot";
import { core } from "./context";
import { QUEUE, getQueue, type InboundJob, type NoShowJob, type NotifyJob, type StatusJob } from "./jobs";
import { PermanentSendError } from "./messaging/whatsapp-cloud";
import { applyDeliveryStatus, deliverNotification, markNotificationFailed } from "./notify";
import { deliverPush } from "./push";
import { expireStaleTokens, handleNoShowTimer, runRetention } from "./timers";

export interface WorkerOptions {
  connection: Redis;
  /** Seconds an idle worker blocks waiting for jobs. Higher = fewer Redis commands (free Redis tiers). */
  drainDelaySec?: number;
  prefix: string;
  retentionDays?: number;
  concurrency?: number;
}

export async function startWorkers(opts: WorkerOptions): Promise<Worker[]> {
  const base = {
    connection: opts.connection,
    prefix: opts.prefix,
    drainDelay: opts.drainDelaySec ?? Number(process.env.WORKER_DRAIN_DELAY_SEC ?? 5),
    // Stalled-job checks every 2 min instead of 30 s (also cuts idle Redis traffic).
    stalledInterval: 120_000,
  };
  const log = core().logger;

  const notifications = new Worker(
    QUEUE.notifications,
    async (job: Job<NotifyJob>) => {
      if (job.name === "push") return deliverPush(job.data.tokenId, job.data.type);
      try {
        return await deliverNotification(job.data.tokenId, job.data.type, job.data.notificationId);
      } catch (err) {
        const notificationId = (err as { notificationId?: string }).notificationId;
        if (notificationId && !job.data.notificationId) await job.updateData({ ...job.data, notificationId });
        if (err instanceof PermanentSendError) {
          if (notificationId) await markNotificationFailed(notificationId, err.message);
          throw new UnrecoverableError(err.message);
        }
        throw err;
      }
    },
    { ...base, concurrency: opts.concurrency ?? 10 },
  );
  notifications.on("failed", async (job, err) => {
    if (!job || job.name === "push") return;
    const final = job.attemptsMade >= (job.opts.attempts ?? 1) || err instanceof UnrecoverableError;
    log.warn({ jobId: job.id, attempt: job.attemptsMade, err: err.message, final }, "notification failed");
    if (final && job.data.notificationId) await markNotificationFailed(job.data.notificationId, err.message).catch(() => {});
  });

  const timers = new Worker(
    QUEUE.timers,
    async (job: Job<NoShowJob>) => {
      if (job.name === "no-show") return handleNoShowTimer(job.data.tokenId, job.data.version);
      return null;
    },
    { ...base, concurrency: 5 },
  );

  const inbound = new Worker(
    QUEUE.inbound,
    async (job: Job<InboundJob | StatusJob>) => {
      if (job.name === "message") return handleInbound((job.data as InboundJob).message);
      if (job.name === "status") {
        const s = job.data as StatusJob;
        return applyDeliveryStatus(s.providerMessageId, s.status, s.error);
      }
      return null;
    },
    // Concurrency 1 keeps one customer's messages in order (simple and enough for a demo-scale bot).
    { ...base, concurrency: 1 },
  );

  const maintenance = new Worker(
    QUEUE.maintenance,
    async (job) => {
      if (job.name === "retention") return runRetention(opts.retentionDays ?? 90);
      if (job.name === "expire-stale") return expireStaleTokens();
      return null;
    },
    base,
  );
  // Daily at 03:00 server time.
  await getQueue(QUEUE.maintenance).upsertJobScheduler("retention-daily", { pattern: "0 3 * * *" }, { name: "retention" });
  // Hourly: close tokens left over from an earlier local day (branches can be in any time zone).
  await getQueue(QUEUE.maintenance).upsertJobScheduler("expire-stale-hourly", { pattern: "5 * * * *" }, { name: "expire-stale" });

  for (const w of [notifications, timers, inbound, maintenance]) {
    w.on("error", (err) => log.error({ err, worker: w.name }, "worker error"));
  }
  return [notifications, timers, inbound, maintenance];
}
