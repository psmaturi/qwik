import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import { prisma } from "@tokenflow/db";
import { makeApp, registerOwner, setupBranch, type BranchSetup, type Owner } from "./helpers";

let app: FastifyInstance;
let owner: Owner;
let b: BranchSetup;

beforeAll(async () => {
  app = await makeApp();
  owner = await registerOwner(app);
  b = await setupBranch(app, owner);
  const svc = b.services[0]!;
  // Three finished visits yesterday at 10:15 IST (04:45 UTC): wait 10 min, service 5 min.
  const day = new Date(Date.now() - 86_400_000).toISOString().slice(0, 10);
  for (let i = 1; i <= 3; i++) {
    const joinedAt = new Date(`${day}T10:15:00+05:30`);
    const calledAt = new Date(joinedAt.getTime() + 600_000);
    const servedAt = new Date(calledAt.getTime() + 30_000);
    const t = await prisma.token.create({
      data: {
        orgId: owner.orgId,
        branchId: b.id,
        serviceId: svc.id,
        serviceDate: new Date(`${day}T00:00:00Z`),
        number: i,
        displayCode: `${svc.prefix}${i}`,
        status: i === 3 ? "NO_SHOW" : "COMPLETED",
        channel: "WHATSAPP",
        publicSlug: `analytics-test-${b.id}-${i}`,
        estWaitSec: 480, // estimated 8 min, actual 10 → 2 min error
        joinedAt,
        calledAt,
        servedAt: i === 3 ? null : servedAt,
        completedAt: i === 3 ? null : new Date(servedAt.getTime() + 300_000),
      },
    });
    if (i === 1) await prisma.feedback.create({ data: { tokenId: t.id, rating: 4 } });
  }
});
afterAll(async () => {
  await app.close();
});

describe("analytics", () => {
  it("computes waits, service time, no-show rate, estimate accuracy and ratings", async () => {
    const res = await app.inject({ method: "GET", url: `/analytics?branchId=${b.id}`, headers: owner.auth });
    const { summary, ratings } = res.json();
    expect(summary).toMatchObject({ joined: 3, completed: 2, noShows: 1, avgWaitSec: 600, avgServiceSec: 300, estimateErrorSec: 120 });
    expect(summary.noShowRate).toBeCloseTo(1 / 3);
    expect(ratings).toMatchObject({ count: 1, average: 4 });
  });

  it("buckets the heatmap in the branch's local time (10:15 IST → hour 10)", async () => {
    const res = await app.inject({ method: "GET", url: `/analytics?branchId=${b.id}`, headers: owner.auth });
    const cells = res.json().heatmap as { hour: number; count: number }[];
    expect(cells).toEqual([expect.objectContaining({ hour: 10, count: 3 })]);
  });

  it("exports visits as CSV, safe against spreadsheet formula injection", async () => {
    await prisma.customer.create({ data: { name: "=HYPERLINK(\"http://evil\")" } }).then((c) =>
      prisma.token.updateMany({ where: { branchId: b.id, number: 2 }, data: { customerId: c.id } }),
    );
    const res = await app.inject({ method: "GET", url: `/analytics/export.csv?branchId=${b.id}`, headers: owner.auth });
    expect(res.headers["content-type"]).toContain("text/csv");
    const lines = res.body.trim().split("\n");
    expect(lines).toHaveLength(4); // header + 3 visits
    expect(lines[0]).toContain("wait_min");
    expect(res.body).toContain(`"'=HYPERLINK(""http://evil"")"`);
    expect(res.body).not.toMatch(/(^|,)"=HYPERLINK/m);
  });

  it("only ever shows the caller's own organization", async () => {
    const res = await app.inject({ method: "GET", url: "/analytics", headers: (await registerOwner(app)).auth });
    expect(res.json().summary.joined).toBe(0); // another org sees only its own (empty) data
  });
});
