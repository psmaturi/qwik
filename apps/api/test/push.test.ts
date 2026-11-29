import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import type { Worker } from "bullmq";
import { prisma } from "@qwik/db";
import { core, startWorkers, type PushPayload, type PushSender, type PushSubscriptionInput } from "@qwik/core";
import { makeApp, registerOwner, setupBranch, webJoin, type BranchSetup, type Owner } from "./helpers";

/** Records pushes instead of calling Google/Mozilla/Apple. */
class FakePushSender implements PushSender {
  sent: { endpoint: string; payload: PushPayload; urgency: string }[] = [];
  gone = new Set<string>();
  async send(sub: PushSubscriptionInput, payload: PushPayload, urgency: "normal" | "high") {
    if (this.gone.has(sub.endpoint)) throw Object.assign(new Error("Gone"), { statusCode: 410 });
    this.sent.push({ endpoint: sub.endpoint, payload, urgency });
  }
}

let app: FastifyInstance;
let owner: Owner;
let b: BranchSetup;
let workers: Worker[];
const fake = new FakePushSender();

const sub = (id: string) => ({
  endpoint: `https://fcm.googleapis.com/fcm/send/${id}`,
  keys: { p256dh: "BNcRdreALRFXTkOOUHK1EtK2wtaz5Ry4YfYCA_0QTpQtUbVlUls0VJXg7A8u-Ts1XbjhazAkj7I99e8QcYP7DkM", auth: "tBHItJI5svbpez7KI4CCXg" },
});

async function waitFor<T>(fn: () => T | undefined | null | false, timeout = 8000): Promise<T> {
  const start = Date.now();
  for (;;) {
    const v = fn();
    if (v) return v;
    if (Date.now() - start > timeout) throw new Error("waitFor timed out");
    await new Promise((r) => setTimeout(r, 50));
  }
}

beforeAll(async () => {
  app = await makeApp();
  core().push = fake;
  owner = await registerOwner(app);
  b = await setupBranch(app, owner);
  workers = await startWorkers({ connection: core().redis, prefix: "tf-test" });
});
afterAll(async () => {
  await Promise.all(workers.map((w) => w.close()));
  await app.close();
});
beforeEach(() => {
  fake.sent = [];
});

describe("browser push notifications", () => {
  it("publishes the VAPID public key (never the private one)", async () => {
    const res = await app.inject({ method: "GET", url: "/public/push/key" });
    expect(res.json()).toEqual({ publicKey: "test-public-key" });
  });

  it("a web joiner who turned on notifications gets 'It's your turn' when called", async () => {
    const t = await webJoin(app, b.shortCode, b.services[0]!.id);
    const r = await app.inject({ method: "POST", url: `/public/t/${t.slug}/push`, payload: sub("phone-1") });
    expect(r.statusCode).toBe(201);

    await app.inject({ method: "POST", url: `/counters/${b.counters[0]!.id}/call-next`, headers: owner.auth });
    const push = await waitFor(() => fake.sent.find((p) => p.payload.title.startsWith("It's your turn")));
    expect(push.payload).toMatchObject({ title: `It's your turn: ${t.displayCode}`, body: `Please go to ${b.counters[0]!.name} now.`, url: `/t/${t.slug}`, requireInteraction: true });
    expect(push.urgency).toBe("high");
    expect(push.endpoint).toContain("phone-1");
  });

  it("rejects endpoints that aren't real push services (SSRF guard)", async () => {
    const t = await webJoin(app, b.shortCode, b.services[0]!.id);
    for (const endpoint of ["http://169.254.169.254/latest/meta-data", "https://localhost/push", "https://fcm.googleapis.com.evil.example/x", "https://fcm.googleapis.com:8443/x"]) {
      const r = await app.inject({ method: "POST", url: `/public/t/${t.slug}/push`, payload: { ...sub("x"), endpoint } });
      expect(r.statusCode).toBe(400);
    }
  });

  it("forgets a subscription the browser has dropped (410 Gone)", async () => {
    const busy = await prisma.token.findFirst({ where: { counterId: b.counters[0]!.id, status: { in: ["CALLED", "SERVING"] } } });
    if (busy) await app.inject({ method: "POST", url: `/tokens/${busy.id}/cancel`, headers: owner.auth });
    await prisma.token.updateMany({ where: { branchId: b.id, status: "WAITING" }, data: { status: "CANCELLED" } });

    const t = await webJoin(app, b.shortCode, b.services[0]!.id);
    await app.inject({ method: "POST", url: `/public/t/${t.slug}/push`, payload: sub("dropped") });
    fake.gone.add(sub("dropped").endpoint);
    await app.inject({ method: "POST", url: `/counters/${b.counters[0]!.id}/call-next`, headers: owner.auth });

    const token = await prisma.token.findUniqueOrThrow({ where: { publicSlug: t.slug } });
    const deadline = Date.now() + 8000;
    let remaining = 1;
    while (remaining > 0 && Date.now() < deadline) {
      remaining = await prisma.pushSubscription.count({ where: { tokenId: token.id } });
      if (remaining > 0) await new Promise((r) => setTimeout(r, 100));
    }
    expect(remaining).toBe(0);
  });

  it("customers cancelling on their own page don't get a push about it", async () => {
    const t = await webJoin(app, b.shortCode, b.services[0]!.id);
    await app.inject({ method: "POST", url: `/public/t/${t.slug}/push`, payload: sub("self-cancel") });
    await app.inject({ method: "POST", url: `/public/t/${t.slug}/cancel` });
    await new Promise((r) => setTimeout(r, 1500));
    expect(fake.sent.filter((p) => p.endpoint.includes("self-cancel"))).toHaveLength(0);
  });

  it("can't subscribe to a finished visit, and unsubscribing works", async () => {
    const t = await webJoin(app, b.shortCode, b.services[0]!.id);
    await app.inject({ method: "POST", url: `/public/t/${t.slug}/push`, payload: sub("unsub") });
    const del = await app.inject({ method: "DELETE", url: `/public/t/${t.slug}/push`, payload: { endpoint: sub("unsub").endpoint } });
    expect(del.statusCode).toBe(204);
    await app.inject({ method: "POST", url: `/public/t/${t.slug}/cancel` });
    const late = await app.inject({ method: "POST", url: `/public/t/${t.slug}/push`, payload: sub("unsub") });
    expect(late.json().error.code).toBe("TOKEN_FINISHED");
  });
});
