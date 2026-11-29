/**
 * WhatsApp Cloud API webhook.
 *  - GET: Meta's verification handshake.
 *  - POST: verify the X-Hub-Signature-256, de-duplicate by message id,
 *    enqueue the work, and return 200 fast (the bot runs in the worker).
 */
import type { FastifyInstance, FastifyRequest } from "fastify";
import { prisma } from "@tokenflow/db";
import { enqueueInbound, enqueueStatus, parseMetaWebhook, verifyMetaSignature } from "@tokenflow/core";
import { config } from "../config";
import { AppError } from "../lib/errors";

declare module "fastify" {
  interface FastifyRequest {
    rawBody?: Buffer;
  }
}

export default async function webhookRoutes(app: FastifyInstance) {
  // Signature verification needs the exact raw bytes, so this plugin keeps them.
  app.addContentTypeParser("application/json", { parseAs: "buffer", bodyLimit: 1024 * 1024 }, (req: FastifyRequest, body: Buffer, done) => {
    req.rawBody = body;
    try {
      done(null, body.length ? JSON.parse(body.toString("utf8")) : {});
    } catch {
      done(new AppError(400, "BAD_JSON", "Invalid JSON"), undefined);
    }
  });

  app.get("/webhooks/whatsapp", { config: { rateLimit: false } }, async (req, reply) => {
    const q = req.query as Record<string, string | undefined>;
    if (q["hub.mode"] === "subscribe" && config.WHATSAPP_VERIFY_TOKEN && q["hub.verify_token"] === config.WHATSAPP_VERIFY_TOKEN) {
      return reply.type("text/plain").send(q["hub.challenge"] ?? "");
    }
    return reply.code(403).send({ error: { code: "FORBIDDEN", message: "Verification failed" } });
  });

  app.post("/webhooks/whatsapp", { config: { rateLimit: false } }, async (req, reply) => {
    const secret = config.WHATSAPP_APP_SECRET;
    if (secret) {
      if (!req.rawBody || !verifyMetaSignature(req.rawBody, req.headers["x-hub-signature-256"] as string | undefined, secret)) {
        req.log.warn("rejected webhook with bad signature");
        return reply.code(401).send({ error: { code: "BAD_SIGNATURE", message: "Invalid signature" } });
      }
    } else if (config.NODE_ENV === "production") {
      req.log.error("WHATSAPP_APP_SECRET is not set; refusing unsigned webhooks in production");
      return reply.code(503).send({ error: { code: "MISCONFIGURED", message: "Webhook not configured" } });
    }

    const { messages, statuses } = parseMetaWebhook(req.body);
    let accepted = 0;
    for (const m of messages) {
      // Idempotency: Meta may deliver the same message more than once.
      const { count } = await prisma.processedMessage.createMany({
        data: [{ providerMessageId: m.providerMessageId }],
        skipDuplicates: true,
      });
      if (count === 0) {
        req.log.info({ id: m.providerMessageId }, "duplicate webhook message ignored");
        continue;
      }
      await enqueueInbound(m);
      accepted++;
    }
    for (const s of statuses) await enqueueStatus(s);
    return reply.send({ ok: true, accepted, duplicates: messages.length - accepted });
  });
}
