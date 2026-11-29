import { createHmac, timingSafeEqual } from "node:crypto";
import type { InboundMessage } from "./types";

/** Verifies Meta's X-Hub-Signature-256 header (HMAC-SHA256 of the raw body with the app secret). */
export function verifyMetaSignature(rawBody: Buffer, header: string | undefined, appSecret: string): boolean {
  if (!header?.startsWith("sha256=")) return false;
  const expected = createHmac("sha256", appSecret).update(rawBody).digest();
  const given = Buffer.from(header.slice(7), "hex");
  return given.length === expected.length && timingSafeEqual(given, expected);
}

export function signMetaBody(rawBody: Buffer | string, appSecret: string): string {
  return `sha256=${createHmac("sha256", appSecret).update(rawBody).digest("hex")}`;
}

interface MetaWebhook {
  object?: string;
  entry?: {
    changes?: {
      field?: string;
      value?: {
        contacts?: { wa_id?: string; profile?: { name?: string } }[];
        messages?: {
          id: string;
          from: string;
          timestamp?: string;
          type: string;
          text?: { body?: string };
          button?: { text?: string; payload?: string };
          interactive?: {
            type?: string;
            button_reply?: { id: string; title: string };
            list_reply?: { id: string; title: string; description?: string };
          };
        }[];
        statuses?: { id: string; status: string; recipient_id?: string; errors?: { title?: string; message?: string }[] }[];
      };
    }[];
  }[];
}

export interface ParsedWebhook {
  messages: InboundMessage[];
  statuses: { providerMessageId: string; status: "sent" | "delivered" | "read" | "failed"; error: string | null }[];
}

/** Normalizes a WhatsApp Cloud API webhook payload. Unknown shapes are ignored, never thrown on. */
export function parseMetaWebhook(body: unknown): ParsedWebhook {
  const out: ParsedWebhook = { messages: [], statuses: [] };
  const payload = body as MetaWebhook;
  for (const entry of payload?.entry ?? []) {
    for (const change of entry.changes ?? []) {
      const value = change.value;
      if (!value) continue;
      const names = new Map((value.contacts ?? []).map((c) => [c.wa_id, c.profile?.name ?? null]));
      for (const m of value.messages ?? []) {
        let text = "";
        let replyId: string | null = null;
        if (m.type === "text") text = m.text?.body ?? "";
        else if (m.type === "interactive") {
          const r = m.interactive?.button_reply ?? m.interactive?.list_reply;
          text = r?.title ?? "";
          replyId = r?.id ?? null;
        } else if (m.type === "button") {
          text = m.button?.text ?? "";
          replyId = m.button?.payload ?? null;
        } else {
          text = ""; // images, audio, location... → bot replies with help
        }
        out.messages.push({
          providerMessageId: m.id,
          from: m.from,
          profileName: names.get(m.from) ?? null,
          text,
          replyId,
          timestamp: m.timestamp ? Number(m.timestamp) : undefined,
        });
      }
      for (const s of value.statuses ?? []) {
        if (!["sent", "delivered", "read", "failed"].includes(s.status)) continue;
        out.statuses.push({
          providerMessageId: s.id,
          status: s.status as "sent" | "delivered" | "read" | "failed",
          error: s.errors?.[0]?.message ?? s.errors?.[0]?.title ?? null,
        });
      }
    }
  }
  return out;
}

/** Builds a webhook payload exactly like Meta's — used by the simulator, the CLI script and tests. */
export function buildMetaWebhook(input: { from: string; text?: string; replyId?: string; replyTitle?: string; profileName?: string; messageId?: string }) {
  const from = input.from.replace(/\D/g, "");
  const id = input.messageId ?? `wamid.SIM${Date.now()}${Math.random().toString(36).slice(2, 10)}`;
  const message = input.replyId
    ? {
        id,
        from,
        timestamp: String(Math.floor(Date.now() / 1000)),
        type: "interactive",
        interactive: input.replyId.startsWith("rate:") || input.replyId.startsWith("svc:") || input.replyId.startsWith("tok:")
          ? { type: "list_reply", list_reply: { id: input.replyId, title: input.replyTitle ?? input.replyId } }
          : { type: "button_reply", button_reply: { id: input.replyId, title: input.replyTitle ?? input.replyId } },
      }
    : { id, from, timestamp: String(Math.floor(Date.now() / 1000)), type: "text", text: { body: input.text ?? "" } };
  return {
    object: "whatsapp_business_account",
    entry: [
      {
        id: "SIMULATED",
        changes: [
          {
            field: "messages",
            value: {
              messaging_product: "whatsapp",
              metadata: { display_phone_number: "15550000000", phone_number_id: "SIMULATED" },
              contacts: [{ wa_id: from, profile: { name: input.profileName ?? "Simulator" } }],
              messages: [message],
            },
          },
        ],
      },
    ],
  };
}
