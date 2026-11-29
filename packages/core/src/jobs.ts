import { Queue } from "bullmq";
import type { NotificationType } from "@tokenflow/db";
import type { InboundMessage } from "./messaging/types";
import { core } from "./context";

export const QUEUE = {
  notifications: "notifications",
  timers: "timers",
  inbound: "inbound",
  maintenance: "maintenance",
} as const;
export type QueueName = (typeof QUEUE)[keyof typeof QUEUE];

export interface NotifyJob {
  tokenId: string;
  type: NotificationType;
  notificationId?: string;
}
export interface NoShowJob {
  tokenId: string;
  /** Token version when the timer was set; any later change (recall, start...) makes the job a no-op. */
  version: number;
}
export interface InboundJob {
  message: InboundMessage;
}
export interface StatusJob {
  providerMessageId: string;
  status: "sent" | "delivered" | "read" | "failed";
  error?: string | null;
}

const queues = new Map<QueueName, Queue>();

export function getQueue(name: QueueName): Queue {
  let q = queues.get(name);
  if (!q) {
    const c = core();
    q = new Queue(name, { connection: c.redis, prefix: c.queuePrefix });
    queues.set(name, q);
  }
  return q;
}

export async function closeQueues() {
  await Promise.allSettled([...queues.values()].map((q) => q.close()));
  queues.clear();
}

/** One-shot notifications are de-duplicated by job id so a retry storm can't spam the customer. */
const ONCE: NotificationType[] = ["JOINED", "ALMOST_TURN", "COMPLETED", "NO_SHOW", "CANCELLED", "LATE"];

export async function enqueueNotification(tokenId: string, type: NotificationType, version?: number) {
  const jobId = ONCE.includes(type) ? `notify-${tokenId}-${type}-${version ?? 0}` : undefined;
  await getQueue(QUEUE.notifications).add("notify", { tokenId, type } satisfies NotifyJob, {
    jobId,
    attempts: 5,
    backoff: { type: "exponential", delay: 2_000 },
    removeOnComplete: { age: 86_400, count: 5_000 },
    removeOnFail: { age: 7 * 86_400 },
  });
}

export async function scheduleNoShow(tokenId: string, version: number, graceSec: number) {
  await getQueue(QUEUE.timers).add("no-show", { tokenId, version } satisfies NoShowJob, {
    jobId: `noshow-${tokenId}-${version}`,
    delay: graceSec * 1000,
    attempts: 3,
    backoff: { type: "fixed", delay: 5_000 },
    removeOnComplete: true,
    removeOnFail: { age: 86_400 },
  });
}

export async function enqueueInbound(message: InboundMessage) {
  await getQueue(QUEUE.inbound).add("message", { message } satisfies InboundJob, {
    // Second line of defence against duplicate webhooks (first: processed_messages table).
    jobId: `in-${message.providerMessageId.replace(/[^A-Za-z0-9_-]/g, "_")}`,
    attempts: 3,
    backoff: { type: "exponential", delay: 1_000 },
    removeOnComplete: { age: 3_600 },
    removeOnFail: { age: 7 * 86_400 },
  });
}

export async function enqueueStatus(update: StatusJob) {
  await getQueue(QUEUE.inbound).add("status", update, { attempts: 3, removeOnComplete: true, removeOnFail: { age: 86_400 } });
}
