/**
 * Send a fake WhatsApp message to the webhook — exactly the payload Meta sends,
 * signed with WHATSAPP_APP_SECRET when it's set — and print the bot's replies.
 *
 *   npm run webhook:simulate -- --from 919876543210 --text "JOIN BR-DEMO"
 *   npm run webhook:simulate -- --from 919876543210 --reply confirm:yes
 *   npm run webhook:simulate -- --from 919876543210 --text "STATUS" --twice   (tests de-duplication)
 */
import { buildMetaWebhook, signMetaBody } from "@tokenflow/core";

const flag = (name: string) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? process.argv[i + 1] : undefined;
};
const API = process.env.LOAD_API_URL ?? `http://localhost:${process.env.API_PORT ?? 4100}`;
const from = flag("from") ?? "919876543210";
const text = flag("text");
const reply = flag("reply");
const twice = process.argv.includes("--twice");

if (!text && !reply) {
  console.error('Give --text "..." or --reply <button-id>');
  process.exit(1);
}

const body = JSON.stringify(buildMetaWebhook({ from, text, replyId: reply, replyTitle: reply, profileName: flag("name") ?? "CLI Tester" }));
const headers: Record<string, string> = { "content-type": "application/json" };
if (process.env.WHATSAPP_APP_SECRET) headers["x-hub-signature-256"] = signMetaBody(body, process.env.WHATSAPP_APP_SECRET);

async function main() {
  const before = await fetch(`${API}/dev/whatsapp/${from}`).then((r) => (r.ok ? r.json() : { messages: [] })).catch(() => ({ messages: [] }));
  const seen = (before.messages as unknown[]).length;

  for (let i = 0; i < (twice ? 2 : 1); i++) {
    const res = await fetch(`${API}/webhooks/whatsapp`, { method: "POST", headers, body });
    console.log(`webhook → ${res.status} ${await res.text()}`);
  }

  // Show what the bot sent back (dev outbox only; with real WhatsApp, check the phone).
  await new Promise((r) => setTimeout(r, 1500));
  const after = await fetch(`${API}/dev/whatsapp/${from}`).then((r) => (r.ok ? r.json() : null)).catch(() => null);
  if (!after) {
    console.log("(Replies go to the real WhatsApp number — dev outbox not available.)");
  } else {
    for (const m of (after.messages as { direction: string; text: string; buttons?: { id: string; title: string }[]; list?: { rows: { id: string; title: string }[] } }[]).slice(seen)) {
      if (m.direction !== "out") continue;
      console.log(`\nbot: ${m.text}`);
      if (m.buttons) console.log(`     buttons: ${m.buttons.map((b) => `[${b.title}] (${b.id})`).join("  ")}`);
      if (m.list) console.log(`     list: ${m.list.rows.map((r) => `${r.title} (${r.id})`).join(" | ")}`);
    }
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
