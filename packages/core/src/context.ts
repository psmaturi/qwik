import type { Redis } from "ioredis";
import type { MessagingProvider } from "./messaging/types";

/** Anything with socket.io's `to(room).emit(...)` shape: the io Server (API) or a redis Emitter (worker). */
export interface Broadcaster {
  to(room: string): { emit(event: string, ...args: any[]): unknown };
}

export interface Logger {
  info(obj: unknown, msg?: string): void;
  warn(obj: unknown, msg?: string): void;
  error(obj: unknown, msg?: string): void;
}

export interface CoreContext {
  redis: Redis;
  broadcaster: Broadcaster | null;
  messaging: MessagingProvider;
  webPublicUrl: string;
  defaultCountryCode: string;
  /** BullMQ key prefix (tests use their own so they never touch dev queues). */
  queuePrefix: string;
  logger: Logger;
}

let ctx: CoreContext | null = null;

export function configureCore(c: CoreContext) {
  ctx = c;
}

export function core(): CoreContext {
  if (!ctx) throw new Error("@tokenflow/core is not configured: call configureCore() at startup");
  return ctx;
}

export function setBroadcaster(b: Broadcaster | null) {
  core().broadcaster = b;
}
