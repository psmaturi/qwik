import { randomUUID } from "node:crypto";
import type { Redis } from "ioredis";
import type { MessagingProvider, OutgoingMessage, SendResult } from "./types";

/**
 * Development "WhatsApp": messages are stored in Redis per phone so the
 * built-in simulator page can show the conversation. Used automatically when
 * no WhatsApp Cloud API credentials are configured.
 */
export interface ChatEntry {
  id: string;
  direction: "in" | "out";
  at: string;
  text: string;
  buttons?: { id: string; title: string }[];
  list?: { button: string; rows: { id: string; title: string; description?: string }[] };
}

const key = (phone: string) => `tf:dev:wa:${phone.replace(/\D/g, "")}`;
const MAX_ENTRIES = 200;

export async function appendChat(redis: Redis, phone: string, entry: Omit<ChatEntry, "id" | "at"> & { id?: string }) {
  const full: ChatEntry = { id: entry.id ?? randomUUID(), at: new Date().toISOString(), ...entry };
  await redis.multi().rpush(key(phone), JSON.stringify(full)).ltrim(key(phone), -MAX_ENTRIES, -1).expire(key(phone), 86_400).exec();
  return full;
}

export async function readChat(redis: Redis, phone: string): Promise<ChatEntry[]> {
  const items = await redis.lrange(key(phone), 0, -1);
  return items.map((s) => JSON.parse(s) as ChatEntry);
}

export async function clearChat(redis: Redis, phone: string) {
  await redis.del(key(phone));
}

export class DevOutboxProvider implements MessagingProvider {
  readonly name = "dev-outbox";
  constructor(private readonly redis: Redis) {}

  async send(msg: OutgoingMessage): Promise<SendResult> {
    const entry = await appendChat(this.redis, msg.to, {
      id: `dev-${randomUUID()}`,
      direction: "out",
      text: msg.text,
      buttons: msg.buttons,
      list: msg.list,
    });
    return { providerMessageId: entry.id };
  }
}
