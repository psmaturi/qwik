import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import type { Worker } from "bullmq";
import { prisma } from "@tokenflow/db";
import { buildMetaWebhook, core, handleNoShowTimer, readChat, signMetaBody, startWorkers, type ChatEntry } from "@tokenflow/core";
import { makeApp, registerOwner, setupBranch, uniquePhone, webJoin, type BranchSetup, type Owner } from "./helpers";

let app: FastifyInstance;
let owner: Owner;
let clinic: BranchSetup;
let workers: Worker[];

beforeAll(async () => {
  app = await makeApp();
  owner = await registerOwner(app, "CLINIC", "City Clinic Test");
  clinic = await setupBranch(app, owner, "CLINIC");
  // Run the real BullMQ processors in-process (dev outbox provider → readable chat log).
  workers = await startWorkers({ connection: core().redis, prefix: "tf-test" });
});
afterAll(async () => {
  await Promise.all(workers.map((w) => w.close()));
  await app.close();
});

const say = (from: string, body: { text?: string; replyId?: string; replyTitle?: string }) =>
  app.inject({ method: "POST", url: "/dev/whatsapp/send", payload: { from, profileName: "Asha Verma", ...body } });

/** Wait until the bot has sent `count` more outgoing messages to this phone. */
async function botReplies(phone: string, after: number, count = 1, timeout = 8000): Promise<ChatEntry[]> {
  const start = Date.now();
  for (;;) {
    const out = (await readChat(core().redis, phone)).filter((m) => m.direction === "out");
    if (out.length >= after + count) return out.slice(after);
    if (Date.now() - start > timeout) throw new Error(`no bot reply; got: ${JSON.stringify(out.slice(after))}`);
    await new Promise((r) => setTimeout(r, 100));
  }
}
async function waitFor<T>(fn: () => Promise<T | undefined | null>, timeout = 8000): Promise<T> {
  const start = Date.now();
  for (;;) {
    const v = await fn();
    if (v) return v;
    if (Date.now() - start > timeout) throw new Error("waitFor timed out");
    await new Promise((r) => setTimeout(r, 100));
  }
}
const outCount = async (phone: string) => (await readChat(core().redis, phone)).filter((m) => m.direction === "out").length;

describe("webhook security", () => {
  it("answers Meta's verification handshake only with the right verify token", async () => {
    const ok = await app.inject({ method: "GET", url: "/webhooks/whatsapp?hub.mode=subscribe&hub.verify_token=test-verify-token&hub.challenge=12345" });
    expect(ok.body).toBe("12345");
    const bad = await app.inject({ method: "GET", url: "/webhooks/whatsapp?hub.mode=subscribe&hub.verify_token=wrong&hub.challenge=1" });
    expect(bad.statusCode).toBe(403);
  });

  it("rejects webhooks with a missing or wrong signature", async () => {
    const payload = JSON.stringify(buildMetaWebhook({ from: "919000000001", text: "HI" }));
    const none = await app.inject({ method: "POST", url: "/webhooks/whatsapp", payload, headers: { "content-type": "application/json" } });
    expect(none.statusCode).toBe(401);
    const wrong = await app.inject({
      method: "POST",
      url: "/webhooks/whatsapp",
      payload,
      headers: { "content-type": "application/json", "x-hub-signature-256": signMetaBody(payload, "other-secret") },
    });
    expect(wrong.statusCode).toBe(401);
  });

  it("processes a re-delivered message only once (idempotent)", async () => {
    const payload = JSON.stringify(buildMetaWebhook({ from: "919000000002", text: "HI", messageId: `wamid.dup-${Date.now()}` }));
    const headers = { "content-type": "application/json", "x-hub-signature-256": signMetaBody(payload, "test-app-secret") };
    const first = await app.inject({ method: "POST", url: "/webhooks/whatsapp", payload, headers });
    const second = await app.inject({ method: "POST", url: "/webhooks/whatsapp", payload, headers });
    expect(first.json()).toMatchObject({ accepted: 1, duplicates: 0 });
    expect(second.json()).toMatchObject({ accepted: 0, duplicates: 1 });
  });
});

describe("WhatsApp bot conversation", () => {
  it("QR → JOIN → choose service → answer fields → confirm → token + notifications", async () => {
    const phone = uniquePhone();
    let seen = 0;

    await say(phone, { text: `JOIN ${clinic.shortCode}` });
    const [welcome] = await botReplies(phone, seen);
    seen++;
    expect(welcome!.text).toContain("Welcome to *City Clinic Test*");
    expect(welcome!.buttons?.map((b) => b.title)).toEqual(["General OPD", "Lab tests"]);

    const opd = clinic.services.find((s) => s.prefix === "A")!;
    await say(phone, { replyId: `svc:${opd.id}`, replyTitle: "General OPD" });
    const [askName] = await botReplies(phone, seen);
    seen++;
    expect(askName!.text).toContain("Your name");
    expect(askName!.buttons?.[0]!.title).toBe("Asha Verma"); // tap to use WhatsApp profile name

    await say(phone, { replyId: "opt:__profile", replyTitle: "Asha Verma" });
    const [askAge] = await botReplies(phone, seen);
    seen++;
    expect(askAge!.text).toContain("Age");

    await say(phone, { text: "two hundred" });
    const invalid = await botReplies(phone, seen, 2);
    seen += 2;
    expect(invalid[0]!.text).toContain("doesn't look right");

    await say(phone, { text: "34" });
    const [askReason] = await botReplies(phone, seen);
    seen++;
    expect(askReason!.text).toContain("Reason");
    await say(phone, { replyId: "skip", replyTitle: "Skip" });

    const [confirm] = await botReplies(phone, seen);
    seen++;
    expect(confirm!.text).toContain("Join the *General OPD* queue?");
    expect(confirm!.text).toContain("Asha Verma");

    await say(phone, { replyId: "confirm:yes", replyTitle: "Join queue" });
    const [joined] = await botReplies(phone, seen);
    seen++;
    expect(joined!.text).toMatch(/Token: \*A\d+\*/);
    expect(joined!.text).toContain("http://localhost:3000/t/");

    const token = await prisma.token.findFirstOrThrow({ where: { customer: { phone }, status: "WAITING" }, include: { customer: true } });
    expect(token).toMatchObject({ channel: "WHATSAPP", fields: { name: "Asha Verma", age: 34 } });
    expect(token.customer!.name).toBe("Asha Verma");

    // STATUS command
    await say(phone, { text: "status" });
    const [st] = await botReplies(phone, seen);
    seen++;
    expect(st!.text).toContain(token.displayCode);
    expect(st!.text).toMatch(/Position \d+/);

    // Staff calls → "please go to counter" message
    await app.inject({ method: "POST", url: `/counters/${clinic.counters[0]!.id}/call-next`, headers: owner.auth });
    const replies = await botReplies(phone, seen, 1);
    expect(replies.map((r) => r.text).join("\n")).toContain(`please go to *${clinic.counters[0]!.name}* now`);
  });

  it("CANCEL leaves the queue; unknown codes get a friendly reply", async () => {
    const phone = uniquePhone();
    await say(phone, { text: "JOIN BR-NOPE" });
    expect((await botReplies(phone, 0))[0]!.text).toContain("couldn't find that code");

    const lab = clinic.services.find((s) => s.prefix === "L")!;
    await say(phone, { text: clinic.shortCode });
    await botReplies(phone, 1);
    await say(phone, { replyId: `svc:${lab.id}` });
    await botReplies(phone, 2); // name
    await say(phone, { text: "Ravi" });
    await botReplies(phone, 3); // confirm
    await say(phone, { text: "yes" });
    await botReplies(phone, 4); // joined

    await say(phone, { text: "CANCEL" });
    const [cancelled] = await botReplies(phone, 5);
    expect(cancelled!.text).toContain("has been cancelled");
    expect(await prisma.token.count({ where: { customer: { phone }, status: "CANCELLED" } })).toBe(1);
  });

  it("feedback after service is collected with a 1–5 list", async () => {
    const phone = uniquePhone();
    const lab = clinic.services.find((s) => s.prefix === "L")!;
    await say(phone, { text: `JOIN ${clinic.shortCode}` });
    await botReplies(phone, 0);
    await say(phone, { replyId: `svc:${lab.id}` });
    await botReplies(phone, 1);
    await say(phone, { text: "Meena" });
    await botReplies(phone, 2);
    await say(phone, { replyId: "confirm:yes" });
    await botReplies(phone, 3);

    const token = await prisma.token.findFirstOrThrow({ where: { customer: { phone }, status: "WAITING" } });
    const labDesk = clinic.counters.find((c) => c.name === "Lab desk")!;
    // Free the lab desk if an earlier test left someone there.
    const busy = await prisma.token.findFirst({ where: { counterId: labDesk.id, status: { in: ["CALLED", "SERVING"] } } });
    if (busy) await app.inject({ method: "POST", url: `/tokens/${busy.id}/cancel`, headers: owner.auth });
    await prisma.token.updateMany({ where: { serviceId: lab.id, status: "WAITING", id: { not: token.id } }, data: { status: "CANCELLED" } });

    await app.inject({ method: "POST", url: `/counters/${labDesk.id}/call/${token.id}`, headers: owner.auth });
    await app.inject({ method: "POST", url: `/tokens/${token.id}/start`, headers: owner.auth });
    await app.inject({ method: "POST", url: `/tokens/${token.id}/complete`, headers: owner.auth });

    // Wait for the "How was your experience?" list (sent by the notification worker).
    const rateMsg = await waitFor(async () => (await readChat(core().redis, phone)).find((m) => m.direction === "out" && m.list));
    expect(rateMsg.text).toContain("How was your experience?");
    expect(rateMsg.list!.rows).toHaveLength(5);

    const before = await outCount(phone);
    await say(phone, { replyId: "rate:5", replyTitle: "Excellent" });
    const [thanks] = await botReplies(phone, before);
    expect(thanks!.text).toContain("Thank you");
    expect((await prisma.feedback.findUnique({ where: { tokenId: token.id } }))?.rating).toBe(5);
  });
});

describe("timers", () => {
  it("auto no-show after the grace period, then the next customer is called automatically", async () => {
    const b = await setupBranch(app, owner);
    const svc = b.services[0]!;
    const a = await webJoin(app, b.shortCode, svc.id);
    const n = await webJoin(app, b.shortCode, svc.id);
    const called = (await app.inject({ method: "POST", url: `/counters/${b.counters[0]!.id}/call-next`, headers: owner.auth })).json().token;

    // Stale timer (token changed since) does nothing.
    expect(await handleNoShowTimer(called.id, called.version - 1)).toBe("stale");
    expect(await handleNoShowTimer(called.id, called.version)).toBe("no-show");

    const sa = (await app.inject({ method: "GET", url: `/public/t/${a.slug}` })).json();
    const sn = (await app.inject({ method: "GET", url: `/public/t/${n.slug}` })).json();
    expect(sa).toMatchObject({ status: "NO_SHOW", canRejoin: true });
    expect(sn).toMatchObject({ status: "CALLED", counterName: b.counters[0]!.name });
  });
});
