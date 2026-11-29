/**
 * Development-only WhatsApp simulator. Messages typed in the simulator are
 * turned into a real Meta-format webhook (correctly signed) and sent through
 * the SAME /webhooks/whatsapp pipeline, so the whole flow — signature check,
 * de-duplication, worker, bot, notifications — runs exactly as in production.
 * Never registered when NODE_ENV=production.
 */
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { appendChat, buildMetaWebhook, clearChat, core, readChat, setBotState, signMetaBody } from "@tokenflow/core";
import { normalizePhone } from "@tokenflow/shared";
import { config } from "../config";
import { badRequest } from "../lib/errors";

const sendBody = z.object({
  from: z.string().min(6).max(20),
  text: z.string().max(1000).optional(),
  replyId: z.string().max(100).optional(),
  replyTitle: z.string().max(100).optional(),
  profileName: z.string().max(60).optional(),
});
const phoneParam = z.object({ phone: z.string().min(6).max(20) });

function phoneOf(raw: string) {
  const p = normalizePhone(raw, config.DEFAULT_COUNTRY_CODE);
  if (!p) throw badRequest("Invalid phone number");
  return p;
}

export default async function devRoutes(app: FastifyInstance) {
  app.get("/dev/info", async () => ({
    messagingProvider: core().messaging.name,
    whatsappNumber: config.WHATSAPP_PHONE_NUMBER ?? null,
  }));

  app.post("/dev/whatsapp/send", { config: { rateLimit: false } }, async (req) => {
    const body = sendBody.parse(req.body);
    const phone = phoneOf(body.from);
    if (!body.text && !body.replyId) throw badRequest("text or replyId is required");
    await appendChat(core().redis, phone, { direction: "in", text: body.replyTitle ?? body.text ?? "" });

    const payload = JSON.stringify(
      buildMetaWebhook({ from: phone, text: body.text, replyId: body.replyId, replyTitle: body.replyTitle, profileName: body.profileName }),
    );
    const headers: Record<string, string> = { "content-type": "application/json" };
    if (config.WHATSAPP_APP_SECRET) headers["x-hub-signature-256"] = signMetaBody(payload, config.WHATSAPP_APP_SECRET);
    const res = await app.inject({ method: "POST", url: "/webhooks/whatsapp", payload, headers });
    return { webhookStatus: res.statusCode, result: res.json() };
  });

  app.get("/dev/whatsapp/:phone", { config: { rateLimit: false } }, async (req) => {
    const { phone } = phoneParam.parse(req.params);
    return { messages: await readChat(core().redis, phoneOf(phone)) };
  });

  app.delete("/dev/whatsapp/:phone", async (req, reply) => {
    const { phone } = phoneParam.parse(req.params);
    const p = phoneOf(phone);
    await clearChat(core().redis, p);
    await setBotState(p, { step: "IDLE" });
    return reply.code(204).send();
  });
}
