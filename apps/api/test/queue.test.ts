import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import { prisma } from "@qwik/db";
import { makeApp, registerOwner, setupBranch, uniquePhone, webJoin, type Owner } from "./helpers";

let app: FastifyInstance;
let owner: Owner;

beforeAll(async () => {
  app = await makeApp();
  owner = await registerOwner(app, "OTHER", "Queue Test Org");
});
afterAll(async () => {
  await app.close();
});

const post = (url: string, payload?: unknown) => app.inject({ method: "POST", url, headers: owner.auth, payload: payload as object });
const status = async (slug: string) => (await app.inject({ method: "GET", url: `/public/t/${slug}` })).json();

async function addCounters(branchId: string, serviceId: string, n: number, capacity = 1) {
  const ids: string[] = [];
  for (let i = 0; i < n; i++) {
    const r = await post(`/branches/${branchId}/counters`, { name: `C${i}-${Math.random().toString(36).slice(2, 6)}`, capacity, status: "OPEN", serviceIds: [serviceId] });
    ids.push(r.json().counter.id);
  }
  return ids;
}

describe("joining", () => {
  it("web join returns a token with live position and estimate", async () => {
    const b = await setupBranch(app, owner);
    const svc = b.services[0]!;
    const t1 = await webJoin(app, b.shortCode, svc.id);
    const t2 = await webJoin(app, b.shortCode, svc.id);
    expect(t1.displayCode).toBe(`${svc.prefix}1`);
    expect(t2.displayCode).toBe(`${svc.prefix}2`);

    const s2 = await status(t2.slug);
    expect(s2).toMatchObject({ status: "WAITING", position: 2, ahead: 1 });
    expect(s2.estimate.sec).toBeGreaterThan(0);
    expect(s2.estimate.label).toBeTypeOf("string");
  });

  it("20 simultaneous joins get 20 unique, consecutive numbers", async () => {
    const b = await setupBranch(app, owner);
    const svc = b.services[0]!;
    const results = await Promise.all(Array.from({ length: 20 }, () => webJoin(app, b.shortCode, svc.id)));
    const numbers = results.map((r) => Number(r.displayCode.slice(svc.prefix.length))).sort((a, c) => a - c);
    expect(numbers).toEqual(Array.from({ length: 20 }, (_, i) => i + 1));
  });

  it("the same phone joining twice (e.g. double tap) gets the same token", async () => {
    const b = await setupBranch(app, owner);
    const phone = uniquePhone();
    const [a, c] = await Promise.all([
      webJoin(app, b.shortCode, b.services[0]!.id, { phone }),
      webJoin(app, b.shortCode, b.services[0]!.id, { phone }),
    ]);
    expect(a.slug).toBe(c.slug);
    expect([a.created, c.created].sort()).toEqual([false, true]);
  });

  it("validates custom fields from the service's schema", async () => {
    const b = await setupBranch(app, owner, "RESTAURANT");
    const res = await app.inject({
      method: "POST",
      url: `/public/b/${b.shortCode}/tokens`,
      payload: { serviceId: b.services[0]!.id, name: "A", fields: { partySize: 99 } },
    });
    expect(res.statusCode).toBe(400);
    expect(res.json().error.details.fieldErrors.partySize).toBeDefined();
  });

  it("a new day closes yesterday's leftovers, so token numbers never repeat in the queue", async () => {
    const b = await setupBranch(app, owner);
    const svc = b.services[0]!;
    const yesterday = new Date(Date.now() - 2 * 86_400_000);
    const day = new Date(`${yesterday.toISOString().slice(0, 10)}T00:00:00.000Z`);
    const old = await prisma.token.create({
      data: {
        orgId: owner.orgId,
        branchId: b.id,
        serviceId: svc.id,
        serviceDate: day,
        number: 1,
        displayCode: `${svc.prefix}1`,
        channel: "WEB",
        publicSlug: `stale-${b.id}`,
        joinedAt: yesterday,
      },
    });
    const fresh = await webJoin(app, b.shortCode, svc.id);
    expect(fresh.displayCode).toBe(`${svc.prefix}1`);
    expect((await prisma.token.findUniqueOrThrow({ where: { id: old.id } })).status).toBe("CANCELLED");
    const q = (await app.inject({ method: "GET", url: `/branches/${b.id}/queue`, headers: owner.auth })).json();
    expect(q.services[0].tokens.map((t: { displayCode: string }) => t.displayCode)).toEqual([`${svc.prefix}1`]);
    expect((await status(fresh.slug)).position).toBe(1);
  });

  it("refuses joins when the branch is closed and when the queue is full", async () => {
    const b = await setupBranch(app, owner);
    const svc = b.services[0]!;
    await app.inject({ method: "PATCH", url: `/services/${svc.id}`, headers: owner.auth, payload: { maxQueue: 1 } });
    await webJoin(app, b.shortCode, svc.id);
    const full = await app.inject({ method: "POST", url: `/public/b/${b.shortCode}/tokens`, payload: { serviceId: svc.id, name: "X", phone: uniquePhone() } });
    expect(full.json().error.code).toBe("QUEUE_FULL");

    await app.inject({ method: "PATCH", url: `/branches/${b.id}`, headers: owner.auth, payload: { isOpen: false } });
    const closed = await app.inject({ method: "POST", url: `/public/b/${b.shortCode}/tokens`, payload: { serviceId: svc.id, name: "X", phone: uniquePhone() } });
    expect(closed.json().error.code).toBe("BRANCH_CLOSED");
  });
});

describe("calling", () => {
  it("10 counters calling at the same moment never get the same token", async () => {
    const b = await setupBranch(app, owner);
    const svc = b.services[0]!;
    const counters = await addCounters(b.id, svc.id, 9);
    counters.push(b.counters[0]!.id);
    for (let i = 0; i < 10; i++) await webJoin(app, b.shortCode, svc.id);

    const results = await Promise.all(counters.map((c) => post(`/counters/${c}/call-next`)));
    expect(results.every((r) => r.statusCode === 200)).toBe(true);
    const called = results.map((r) => r.json().token.id);
    expect(new Set(called).size).toBe(10);
    expect(await prisma.token.count({ where: { serviceId: svc.id, status: "CALLED" } })).toBe(10);
  });

  it("double-clicking Call next on one counter calls only one token", async () => {
    const b = await setupBranch(app, owner);
    for (let i = 0; i < 3; i++) await webJoin(app, b.shortCode, b.services[0]!.id);
    const counter = b.counters[0]!.id;
    const [r1, r2] = await Promise.all([post(`/counters/${counter}/call-next`), post(`/counters/${counter}/call-next`)]);
    expect([r1.statusCode, r2.statusCode].sort()).toEqual([200, 409]);
    expect([r1, r2].find((r) => r.statusCode === 409)!.json().error.code).toBe("COUNTER_BUSY");
  });

  it("an empty queue returns token: null", async () => {
    const b = await setupBranch(app, owner);
    const r = await post(`/counters/${b.counters[0]!.id}/call-next`);
    expect(r.json().token).toBeNull();
  });

  it("a paused counter can't call", async () => {
    const b = await setupBranch(app, owner);
    await app.inject({ method: "PATCH", url: `/counters/${b.counters[0]!.id}`, headers: owner.auth, payload: { status: "PAUSED" } });
    const r = await post(`/counters/${b.counters[0]!.id}/call-next`);
    expect(r.json().error.code).toBe("COUNTER_NOT_OPEN");
  });
});

describe("token lifecycle", () => {
  it("WAITING → CALLED → SERVING → COMPLETED, with an audit trail and invalid moves refused", async () => {
    const b = await setupBranch(app, owner);
    const j = await webJoin(app, b.shortCode, b.services[0]!.id);
    const tokenId = (await prisma.token.findUniqueOrThrow({ where: { publicSlug: j.slug } })).id;

    expect((await post(`/tokens/${tokenId}/complete`)).json().error.code).toBe("INVALID_TRANSITION");
    await post(`/counters/${b.counters[0]!.id}/call-next`);
    expect((await status(j.slug)).status).toBe("CALLED");
    expect((await status(j.slug)).counterName).toBe(b.counters[0]!.name);
    await post(`/tokens/${tokenId}/recall`);
    await post(`/tokens/${tokenId}/start`);
    const done = await post(`/tokens/${tokenId}/complete`);
    expect(done.json().token.status).toBe("COMPLETED");

    const detail = (await app.inject({ method: "GET", url: `/tokens/${tokenId}`, headers: owner.auth })).json().token;
    expect(detail.events.map((e: { toStatus: string }) => e.toStatus)).toEqual(["WAITING", "CALLED", "CALLED", "SERVING", "COMPLETED"]);
    expect(detail.publicSlug).toBeUndefined();

    const fb = await app.inject({ method: "POST", url: `/public/t/${j.slug}/feedback`, payload: { rating: 5 } });
    expect(fb.statusCode).toBe(201);
    expect((await status(j.slug)).feedbackGiven).toBe(true);
  });

  it("skip keeps the customer's place; restore puts them back", async () => {
    const b = await setupBranch(app, owner);
    const svc = b.services[0]!;
    const first = await webJoin(app, b.shortCode, svc.id);
    await webJoin(app, b.shortCode, svc.id);
    const firstId = (await prisma.token.findUniqueOrThrow({ where: { publicSlug: first.slug } })).id;

    await post(`/counters/${b.counters[0]!.id}/call-next`);
    await post(`/tokens/${firstId}/skip`);
    expect((await status(first.slug)).status).toBe("SKIPPED");
    await post(`/tokens/${firstId}/restore`);
    expect(await status(first.slug)).toMatchObject({ status: "WAITING", position: 1 });
  });

  it("no-show can rejoin once, at the back", async () => {
    const b = await setupBranch(app, owner);
    const svc = b.services[0]!;
    const a = await webJoin(app, b.shortCode, svc.id);
    await webJoin(app, b.shortCode, svc.id);
    await post(`/counters/${b.counters[0]!.id}/call-next`);
    const aId = (await prisma.token.findUniqueOrThrow({ where: { publicSlug: a.slug } })).id;
    await post(`/tokens/${aId}/no-show`);

    const rejoin = await app.inject({ method: "POST", url: `/public/t/${a.slug}/rejoin` });
    expect(rejoin.json()).toMatchObject({ status: "WAITING", position: 2 });

    await post(`/tokens/${aId}/skip`);
    await post(`/tokens/${aId}/restore`);
    await post(`/counters/${b.counters[0]!.id}/call-next`); // calls the other token first
    expect((await post(`/tokens/${aId}/rejoin`)).json().error.code).toBe("INVALID_TRANSITION");
  });

  it("'running late' moves the customer back 3 places, once", async () => {
    const b = await setupBranch(app, owner);
    const svc = b.services[0]!;
    const tokens = [];
    for (let i = 0; i < 5; i++) tokens.push(await webJoin(app, b.shortCode, svc.id));
    const late = await app.inject({ method: "POST", url: `/public/t/${tokens[0]!.slug}/late` });
    expect(late.json()).toMatchObject({ status: "WAITING", position: 4 });
    expect((await status(tokens[1]!.slug)).position).toBe(1);
    const again = await app.inject({ method: "POST", url: `/public/t/${tokens[0]!.slug}/late` });
    expect(again.json().error.code).toBe("LATE_LIMIT");
  });

  it("customers can cancel from the status page", async () => {
    const b = await setupBranch(app, owner);
    const t = await webJoin(app, b.shortCode, b.services[0]!.id);
    const r = await app.inject({ method: "POST", url: `/public/t/${t.slug}/cancel` });
    expect(r.json()).toMatchObject({ status: "CANCELLED", finished: true, canCancel: false });
  });
});

describe("serving strategies", () => {
  it("PRIORITY: after 2 priority tokens, 1 normal token is served (no starvation)", async () => {
    const b = await setupBranch(app, owner);
    const svc = b.services[0]!;
    await app.inject({ method: "PATCH", url: `/services/${svc.id}`, headers: owner.auth, payload: { strategy: "PRIORITY", priorityBurst: 2 } });
    const add = async (name: string, priority: number) =>
      (await post(`/services/${svc.id}/tokens`, { name, priority })).json().token as { id: string; displayCode: string };
    const n1 = await add("N1", 0);
    const n2 = await add("N2", 0);
    const p1 = await add("P1", 1);
    const p2 = await add("P2", 1);
    const p3 = await add("P3", 1);

    const order: string[] = [];
    for (let i = 0; i < 5; i++) {
      const called = (await post(`/counters/${b.counters[0]!.id}/call-next`)).json().token;
      order.push(called.id);
      await post(`/tokens/${called.id}/start`);
      await post(`/tokens/${called.id}/complete`);
    }
    expect(order).toEqual([p1.id, p2.id, n1.id, p3.id, n2.id]);
  });

  it("CAPACITY_MATCH: a free 2-seat table takes the earliest group that fits; skipped big groups get priority", async () => {
    const b = await setupBranch(app, owner, "RESTAURANT");
    const svc = b.services[0]!;
    const join = (partySize: number) => post(`/services/${svc.id}/tokens`, { name: `Party of ${partySize}`, fields: { name: "x", partySize } });
    const six = (await join(6)).json().token;
    const two = (await join(2)).json().token;
    const four = (await join(4)).json().token;

    const table2 = b.counters.find((c) => c.capacity === 2)!.id;
    const table6 = b.counters.find((c) => c.capacity === 6)!.id;
    const table4 = b.counters.find((c) => c.capacity === 4)!.id;

    expect((await post(`/counters/${table2}/call-next`)).json().token.id).toBe(two.id);
    expect((await prisma.token.findUniqueOrThrow({ where: { id: six.id } })).passOverCount).toBe(1);
    expect((await post(`/counters/${table4}/call-next`)).json().token.id).toBe(four.id);
    expect((await post(`/counters/${table6}/call-next`)).json().token.id).toBe(six.id);
  });
});

describe("staff tools and privacy", () => {
  it("staff can add walk-ins and see the live queue; the TV display never shows names", async () => {
    const b = await setupBranch(app, owner);
    const svc = b.services[0]!;
    const walk = await post(`/services/${svc.id}/tokens`, { name: "Walk-in Wanda", phone: uniquePhone() });
    expect(walk.statusCode).toBe(201);
    expect(walk.json().statusPath).toMatch(/^\/t\//);

    const q = (await app.inject({ method: "GET", url: `/branches/${b.id}/queue`, headers: owner.auth })).json();
    const tok = q.services[0].tokens[0];
    expect(tok.name).toBe("Walk-in Wanda");
    expect(tok.phoneMasked).toMatch(/•/);
    expect(tok.slug).toBeUndefined();

    await post(`/counters/${b.counters[0]!.id}/call-next`);
    const display = await app.inject({ method: "GET", url: `/public/b/${b.shortCode}/display` });
    const body = display.body;
    expect(display.json().nowServing[0].displayCode).toBe(`${svc.prefix}1`);
    expect(body).not.toContain("Wanda");
    expect(body).not.toMatch(/\+91\d+/);
  });

  it("another organization can't act on this org's tokens or counters", async () => {
    const b = await setupBranch(app, owner);
    const j = await webJoin(app, b.shortCode, b.services[0]!.id);
    const tokenId = (await prisma.token.findUniqueOrThrow({ where: { publicSlug: j.slug } })).id;
    const intruder = await registerOwner(app);
    const r1 = await app.inject({ method: "POST", url: `/tokens/${tokenId}/cancel`, headers: intruder.auth });
    const r2 = await app.inject({ method: "POST", url: `/counters/${b.counters[0]!.id}/call-next`, headers: intruder.auth });
    const r3 = await app.inject({ method: "GET", url: `/branches/${b.id}/queue`, headers: intruder.auth });
    expect([r1.statusCode, r2.statusCode, r3.statusCode]).toEqual([404, 404, 404]);
    expect((await status(j.slug)).status).toBe("WAITING");
  });

  it("unknown status slugs are 404", async () => {
    expect((await app.inject({ method: "GET", url: "/public/t/this-slug-does-not-exist" })).statusCode).toBe(404);
  });
});
