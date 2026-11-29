import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import type { AddressInfo } from "node:net";
import { io as connect, type Socket } from "socket.io-client";
import { prisma } from "@tokenflow/db";
import { makeApp, registerOwner, setupBranch, webJoin, type BranchSetup, type Owner } from "./helpers";

let app: FastifyInstance;
let owner: Owner;
let branch: BranchSetup;
let url: string;
const sockets: Socket[] = [];

beforeAll(async () => {
  app = await makeApp();
  await app.listen({ port: 0, host: "127.0.0.1" });
  url = `http://127.0.0.1:${(app.server.address() as AddressInfo).port}`;
  owner = await registerOwner(app);
  branch = await setupBranch(app, owner);
});
afterAll(async () => {
  sockets.forEach((s) => s.close());
  await app.close();
});

function client(): Socket {
  const s = connect(url, { transports: ["websocket"], forceNew: true });
  sockets.push(s);
  return s;
}

function subscribe(s: Socket, msg: object): Promise<{ ok: boolean; state?: any; error?: string }> {
  return new Promise((resolve) => s.emit("subscribe", msg, resolve));
}

function next<T = any>(s: Socket, event: string, predicate: (d: T) => boolean = () => true, timeout = 5000): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`timeout waiting for ${event}`)), timeout);
    const handler = (d: T) => {
      if (!predicate(d)) return;
      clearTimeout(timer);
      s.off(event, handler);
      resolve(d);
    };
    s.on(event, handler);
  });
}

describe("real-time updates", () => {
  it("staff, TV display and customer page all update when a token is called", async () => {
    const svc = branch.services[0]!;
    const first = await webJoin(app, branch.shortCode, svc.id);
    const second = await webJoin(app, branch.shortCode, svc.id);

    const staff = client();
    const tv = client();
    const customer = client();

    const s1 = await subscribe(staff, { kind: "staff", branchId: branch.id, accessToken: owner.token });
    const s2 = await subscribe(tv, { kind: "display", shortCode: branch.shortCode });
    const s3 = await subscribe(customer, { kind: "token", slug: second.slug });
    expect([s1.ok, s2.ok, s3.ok]).toEqual([true, true, true]);
    // The ack carries full current state (what a reconnecting client re-syncs from).
    expect(s3.state).toMatchObject({ status: "WAITING", position: 2 });
    expect(s1.state.services[0].tokens).toHaveLength(2);

    const staffUpdate = next(staff, "queue:updated", (d: any) => d.counters.some((c: any) => c.current));
    const tvCalled = next(tv, "display:called");
    const tvUpdate = next(tv, "display:update", (d: any) => d.nowServing.length === 1);
    const custUpdate = next(customer, "token:update", (d: any) => d.position === 1);

    const t0 = Date.now();
    await app.inject({ method: "POST", url: `/counters/${branch.counters[0]!.id}/call-next`, headers: owner.auth });
    const [su, called, tu, cu] = await Promise.all([staffUpdate, tvCalled, tvUpdate, custUpdate]);
    const latency = Date.now() - t0;

    expect(called).toMatchObject({ displayCode: first.displayCode, counterName: branch.counters[0]!.name });
    expect(tu.nowServing[0].displayCode).toBe(first.displayCode);
    expect(cu).toMatchObject({ status: "WAITING", position: 1, ahead: 0 });
    expect(su.version).toBeGreaterThan(s1.state.version);
    expect(JSON.stringify(tu)).not.toContain("Guest"); // no names on the TV
    expect(latency).toBeLessThan(2000);
  });

  it("the called customer's page shows the counter, and a finished token gets a refresh signal", async () => {
    const svc = branch.services[0]!;
    // Finish whatever the counter is doing.
    const busy = await prisma.token.findFirst({ where: { counterId: branch.counters[0]!.id, status: { in: ["CALLED", "SERVING"] } } });
    if (busy) await app.inject({ method: "POST", url: `/tokens/${busy.id}/cancel`, headers: owner.auth });
    await prisma.token.updateMany({ where: { serviceId: svc.id, status: "WAITING" }, data: { status: "CANCELLED" } });

    const t = await webJoin(app, branch.shortCode, svc.id);
    const customer = client();
    await subscribe(customer, { kind: "token", slug: t.slug });

    const called = next(customer, "token:update", (d: any) => d.status === "CALLED");
    const res = await app.inject({ method: "POST", url: `/counters/${branch.counters[0]!.id}/call-next`, headers: owner.auth });
    expect((await called).counterName).toBe(branch.counters[0]!.name);

    const refresh = next(customer, "token:refresh");
    const id = res.json().token.id;
    await app.inject({ method: "POST", url: `/tokens/${id}/start`, headers: owner.auth });
    await app.inject({ method: "POST", url: `/tokens/${id}/complete`, headers: owner.auth });
    await refresh;
  });

  it("rejects staff subscriptions without a valid token or from another org", async () => {
    const s = client();
    expect((await subscribe(s, { kind: "staff", branchId: branch.id, accessToken: "nope" })).ok).toBe(false);
    const other = await registerOwner(app);
    expect((await subscribe(s, { kind: "staff", branchId: branch.id, accessToken: other.token })).ok).toBe(false);
    expect((await subscribe(s, { kind: "token", slug: "not-a-real-slug-123" })).ok).toBe(false);
  });
});
