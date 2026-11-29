import type { MessagingProvider, OutgoingMessage, SendResult } from "./types";

export interface WhatsAppCloudConfig {
  phoneNumberId: string;
  accessToken: string;
  apiVersion?: string;
}

/** Error that should NOT be retried (bad number, policy violation, ...). */
export class PermanentSendError extends Error {}

const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

/** Meta WhatsApp Business Platform (Cloud API) sender. */
export class WhatsAppCloudProvider implements MessagingProvider {
  readonly name = "whatsapp-cloud";
  constructor(private readonly cfg: WhatsAppCloudConfig) {}

  async send(msg: OutgoingMessage): Promise<SendResult> {
    const to = msg.to.replace(/\D/g, "");
    let payload: Record<string, unknown>;
    if (msg.buttons?.length) {
      payload = {
        type: "interactive",
        interactive: {
          type: "button",
          body: { text: clip(msg.text, 1024) },
          action: {
            buttons: msg.buttons.slice(0, 3).map((b) => ({ type: "reply", reply: { id: b.id, title: clip(b.title, 20) } })),
          },
        },
      };
    } else if (msg.list?.rows.length) {
      payload = {
        type: "interactive",
        interactive: {
          type: "list",
          body: { text: clip(msg.text, 1024) },
          action: {
            button: clip(msg.list.button, 20),
            sections: [
              {
                title: "Options",
                rows: msg.list.rows.slice(0, 10).map((r) => ({
                  id: r.id,
                  title: clip(r.title, 24),
                  ...(r.description ? { description: clip(r.description, 72) } : {}),
                })),
              },
            ],
          },
        },
      };
    } else {
      payload = { type: "text", text: { body: clip(msg.text, 4096), preview_url: true } };
    }

    const url = `https://graph.facebook.com/${this.cfg.apiVersion ?? "v21.0"}/${this.cfg.phoneNumberId}/messages`;
    const res = await fetch(url, {
      method: "POST",
      headers: { authorization: `Bearer ${this.cfg.accessToken}`, "content-type": "application/json" },
      body: JSON.stringify({ messaging_product: "whatsapp", recipient_type: "individual", to, ...payload }),
      signal: AbortSignal.timeout(10_000),
    });
    const body = (await res.json().catch(() => ({}))) as { messages?: { id: string }[]; error?: { message?: string; code?: number } };
    if (!res.ok || !body.messages?.[0]?.id) {
      const message = `WhatsApp API ${res.status}: ${body.error?.message ?? "unknown error"}`;
      // 4xx (except rate limits) won't succeed on retry.
      if (res.status >= 400 && res.status < 500 && res.status !== 429) throw new PermanentSendError(message);
      throw new Error(message);
    }
    return { providerMessageId: body.messages[0].id };
  }
}
