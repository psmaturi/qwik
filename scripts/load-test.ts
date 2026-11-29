/**
 * Load test: N customers watching their live status pages while staff call
 * people and new customers join.
 *
 *   npm run load-test -- --clients 500 --calls 40 --joins 50
 *
 * Measures:
 *   - update latency: from "Call next" (HTTP sent) until EACH watching customer's
 *     socket receives the new position  → p50 / p95 / p99 / max
 *   - HTTP latency of call-next and of joins under that load
 * Setup tokens are inserted directly (setup isn't what we measure, and it would
 * otherwise trip the per-IP rate limits).
 */
import { performance } from "node:perf_hooks";
import { io, type Socket } from "socket.io-client";
import { prisma } from "@tokenflow/db";
import { generatePublicSlug } from "@tokenflow/shared";

const arg = (name: string, def: number) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? Number(process.argv[i + 1]) : def;
};
const API = process.env.LOAD_API_URL ?? "http://localhost:4100";
const CLIENTS = arg("clients", 500);
const CALLS = arg("calls", 40);
const JOINS = arg("joins", 50);
const COUNTERS = 10;

const pct = (xs: number[], p: number) => {
  if (!xs.length) return NaN;
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.ceil((p / 100) * s.length) - 1)]!;
};
const fmt = (xs: number[]) => `p50 ${pct(xs, 50).toFixed(0)} ms · p95 ${pct(xs, 95).toFixed(0)} ms · p99 ${pct(xs, 99).toFixed(0)} ms · max ${Math.max(...xs).toFixed(0)} ms (n=${xs.length})`;

async function http(path: string, init: RequestInit & { token?: string } = {}) {
  const res = await fetch(`${API}${path}`, {
    ...init,
    headers: { ...(init.body ? { "content-type": "application/json" } : {}), ...(init.token ? { authorization: `Bearer ${init.token}` } : {}), ...(init.headers ?? {}) },
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`${init.method ?? "GET"} ${path} → ${res.status} ${text}`);
  return text ? JSON.parse(text) : undefined;
}

async function main() {
  console.log(`Load test against ${API}: ${CLIENTS} live status pages, ${CALLS} calls, ${JOINS} joins\n`);

  // Remove leftovers from an interrupted earlier run.
  await prisma.organization.deleteMany({ where: { name: { startsWith: "Load " }, users: { some: { email: { endsWith: "@test.tokenflow.dev" } } } } });

  // ---- Setup: a business with one queue and 10 open counters ----
  const id = Math.random().toString(36).slice(2, 8);
  const reg = await http("/auth/register", {
    method: "POST",
    body: JSON.stringify({ orgName: `Load ${id}`, orgType: "OTHER", name: "Load", email: `load-${id}@test.tokenflow.dev`, password: "Password123" }),
  });
  const token: string = reg.accessToken;
  const { branch } = await http("/branches", { method: "POST", token, body: JSON.stringify({ name: "Load branch", template: "OTHER" }) });
  const full = await http(`/branches/${branch.id}`, { token });
  const service = full.branch.services[0];
  const counterIds: string[] = [full.branch.counters[0].id];
  await http(`/counters/${counterIds[0]}`, { method: "PATCH", token, body: JSON.stringify({ status: "OPEN" }) });
  for (let i = 1; i < COUNTERS; i++) {
    const r = await http(`/branches/${branch.id}/counters`, { method: "POST", token, body: JSON.stringify({ name: `Desk ${i + 1}`, status: "OPEN", serviceIds: [service.id] }) });
    counterIds.push(r.counter.id);
  }

  const today = new Date(new Date().toISOString().slice(0, 10));
  const now = Date.now();
  const slugs = Array.from({ length: CLIENTS }, () => generatePublicSlug());
  await prisma.token.createMany({
    data: slugs.map((slug, i) => ({
      orgId: full.branch.orgId,
      branchId: branch.id,
      serviceId: service.id,
      serviceDate: today,
      number: i + 1,
      displayCode: `${service.prefix}${i + 1}`,
      channel: "WEB" as const,
      publicSlug: slug,
      joinedAt: new Date(now - (CLIENTS - i) * 1000),
    })),
  });
  await prisma.dailyCounter.create({ data: { serviceId: service.id, date: today, lastNumber: CLIENTS } });

  // ---- N customers open their status pages ----
  const sockets: Socket[] = [];
  // Per measured call: the FIRST newer update each socket receives (later join updates must not overwrite it).
  const lastVersion = new Map<Socket, number>();
  let firstAfterCall = new Map<Socket, number>();
  let baseline = new Map<Socket, number>();
  const finished = new Set<Socket>();
  const t0 = performance.now();
  await Promise.all(
    slugs.map(
      (slug) =>
        new Promise<void>((resolve, reject) => {
          const s = io(API, { transports: ["websocket"], forceNew: true, reconnection: false });
          sockets.push(s);
          s.on("token:update", (d: { version: number }) => {
            const at = performance.now();
            lastVersion.set(s, d.version);
            if (!firstAfterCall.has(s) && d.version > (baseline.get(s) ?? Infinity)) firstAfterCall.set(s, at);
          });
          // Served / cancelled customers get a final refresh and no more position updates.
          s.on("token:refresh", () => finished.add(s));
          s.on("connect", () => s.emit("subscribe", { kind: "token", slug }, (r: { ok: boolean }) => (r.ok ? resolve() : reject(new Error("subscribe failed")))));
          s.on("connect_error", reject);
        }),
    ),
  );
  console.log(`${CLIENTS} status pages connected and subscribed in ${(performance.now() - t0).toFixed(0)} ms`);

  // ---- Measured phase: staff calls while customers keep joining ----
  const updateLatency: number[] = [];
  const callLatency: number[] = [];
  const joinLatency: number[] = [];
  let missed = 0;

  const joinsDone = (async () => {
    // Spread joins across the call phase.
    for (let i = 0; i < JOINS; i++) {
      const start = performance.now();
      await http(`/services/${service.id}/tokens`, { method: "POST", token, body: JSON.stringify({ name: `Joiner ${i}` }) });
      joinLatency.push(performance.now() - start);
      await new Promise((r) => setTimeout(r, Math.max(20, (CALLS * 350) / JOINS)));
    }
  })();

  for (let i = 0; i < CALLS; i++) {
    const counter = counterIds[i % COUNTERS]!;
    // Free the counter first (not measured).
    const q = await http(`/branches/${branch.id}/queue`, { token });
    const busy = q.counters.find((c: { id: string; current: { id: string } | null }) => c.id === counter)?.current;
    if (busy) {
      await http(`/tokens/${busy.id}/start`, { method: "POST", token });
      await http(`/tokens/${busy.id}/complete`, { method: "POST", token });
      await new Promise((r) => setTimeout(r, 150));
    }

    baseline = new Map(sockets.map((s) => [s, lastVersion.get(s) ?? -1]));
    firstAfterCall = new Map();
    const start = performance.now();
    const res = await http(`/counters/${counter}/call-next`, { method: "POST", token });
    callLatency.push(performance.now() - start);
    if (!res.token) continue;

    // Wait until every still-waiting customer got the update (or 5 s).
    const live = () => sockets.filter((s) => !finished.has(s) && s.connected);
    const deadline = performance.now() + 5000;
    while (performance.now() < deadline && !live().every((s) => firstAfterCall.has(s))) await new Promise((r) => setTimeout(r, 10));
    for (const s of live()) {
      const at = firstAfterCall.get(s);
      if (at !== undefined) updateLatency.push(at - start);
      else missed++;
    }
    await new Promise((r) => setTimeout(r, 200));
  }
  await joinsDone;

  console.log("\nResults");
  console.log(`  Live update to every watching customer: ${fmt(updateLatency)}`);
  console.log(`  Call next (HTTP):                       ${fmt(callLatency)}`);
  console.log(`  Join (HTTP, under load):                ${fmt(joinLatency)}`);
  console.log(`  Sockets that missed an update:          ${missed}`);

  sockets.forEach((s) => s.close());
  await prisma.organization.delete({ where: { id: full.branch.orgId } });
  await prisma.$disconnect();
}

main().catch(async (err) => {
  console.error(err);
  await prisma.$disconnect();
  process.exit(1);
});
