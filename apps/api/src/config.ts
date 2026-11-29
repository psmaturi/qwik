import { z } from "zod";

const envSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  API_PORT: z.coerce.number().int().default(4100),
  API_PUBLIC_URL: z.url().default("http://localhost:4100"),
  WEB_PUBLIC_URL: z.url().default("http://localhost:3100"),
  CORS_ORIGINS: z.string().default("http://localhost:3100"),
  DATABASE_URL: z.string().min(1),
  REDIS_URL: z.string().min(1),
  JWT_ACCESS_SECRET: z.string().min(32),
  JWT_REFRESH_SECRET: z.string().min(32),
  JWT_ACCESS_TTL: z.string().default("15m"),
  JWT_REFRESH_TTL_DAYS: z.coerce.number().int().positive().default(30),
  WHATSAPP_PHONE_NUMBER: z.string().optional(),
  WHATSAPP_PHONE_NUMBER_ID: z.string().optional(),
  WHATSAPP_ACCESS_TOKEN: z.string().optional(),
  WHATSAPP_APP_SECRET: z.string().optional(),
  WHATSAPP_VERIFY_TOKEN: z.string().optional(),
  WHATSAPP_API_VERSION: z.string().default("v21.0"),
  DEFAULT_COUNTRY_CODE: z.string().regex(/^\d{1,3}$/).default("91"),
  RETENTION_DAYS: z.coerce.number().int().min(1).default(90),
  ENABLE_DEV_TOOLS: z.stringbool().default(false),
  /** BullMQ key prefix; tests use their own so they never touch dev queues. */
  QUEUE_PREFIX: z.string().default("tf"),
  VAPID_PUBLIC_KEY: z.string().optional(),
  VAPID_PRIVATE_KEY: z.string().optional(),
  VAPID_SUBJECT: z.string().optional(),
  /** Run the BullMQ workers inside the API process (free hosting without a separate worker). */
  RUN_WORKERS: z.stringbool().default(false),
  /** Public demo: allow the WhatsApp simulator in production, but only while real WhatsApp is NOT connected. */
  DEMO_MODE: z.stringbool().default(false),
});

export type Config = z.infer<typeof envSchema>;

function loadConfig(): Config {
  // Hosts like Render pass the port as PORT.
  const parsed = envSchema.safeParse({ ...process.env, API_PORT: process.env.API_PORT ?? process.env.PORT });
  if (!parsed.success) {
    console.error("Invalid environment configuration:\n" + z.prettifyError(parsed.error));
    process.exit(1);
  }
  return parsed.data;
}

export const config = loadConfig();
export const corsOrigins = config.CORS_ORIGINS.split(",").map((s) => s.trim()).filter(Boolean);

/**
 * WhatsApp simulator routes: on in development (ENABLE_DEV_TOOLS); in production only for a
 * public demo (DEMO_MODE) and never once a real WhatsApp number is connected.
 */
export const devToolsEnabled =
  (config.ENABLE_DEV_TOOLS && config.NODE_ENV !== "production") ||
  (config.DEMO_MODE && !(config.WHATSAPP_ACCESS_TOKEN && config.WHATSAPP_PHONE_NUMBER_ID));
