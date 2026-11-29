export * from "./context";
export * from "./errors";
export * from "./dates";
export * from "./jobs";
export * from "./snapshot";
export * from "./broadcast";
export * from "./queue";
export * from "./notify";
export * from "./bot";
export * from "./bot-state";
export * from "./timers";
export * from "./messaging/types";
export * from "./messaging/whatsapp-cloud";
export * from "./messaging/dev-outbox";
export * from "./messaging/webhook";

import type { Redis } from "ioredis";
import { DevOutboxProvider } from "./messaging/dev-outbox";
import { WhatsAppCloudProvider } from "./messaging/whatsapp-cloud";
import type { MessagingProvider } from "./messaging/types";

/** Real WhatsApp when credentials exist, otherwise the dev simulator outbox. */
export function createMessagingProvider(env: NodeJS.ProcessEnv, redis: Redis): MessagingProvider {
  if (env.WHATSAPP_ACCESS_TOKEN && env.WHATSAPP_PHONE_NUMBER_ID) {
    return new WhatsAppCloudProvider({
      phoneNumberId: env.WHATSAPP_PHONE_NUMBER_ID,
      accessToken: env.WHATSAPP_ACCESS_TOKEN,
      apiVersion: env.WHATSAPP_API_VERSION || undefined,
    });
  }
  return new DevOutboxProvider(redis);
}
export * from "./workers";
export * from "./push";
