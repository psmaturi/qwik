import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import { login, makeApp, registerOwner, uniqueEmail, type Owner } from "./helpers";

let app: FastifyInstance;
let owner: Owner;
let branchId: string;
let shortCode: string;

beforeAll(async () => {
  app = await makeApp();
  owner = await registerOwner(app, "HOTEL", "Sea View Hotel");
  const res = await app.inject({
    method: "POST",
    url: "/branches",
    headers: owner.auth,
    payload: { name: "Sea View — Beach Road", address: "1 Beach Road", template: "HOTEL" },
  });
  expect(res.statusCode).toBe(201);
  branchId = res.json().branch.id;
  shortCode = res.json().branch.shortCode;
});
afterAll(async () => {
  await app.close();
});

describe("branches + QR", () => {
  it("creates a branch from the HOTEL template with services, counters and mapping", async () => {
    expect(shortCode).toMatch(/^BR-[2-9A-Z]{4}$/);
    const res = await app.inject({ method: "GET", url: `/branches/${branchId}`, headers: owner.auth });
    const b = res.json().branch;
    expect(b.services.map((s: { prefix: string }) => s.prefix)).toEqual(["R", "C", "T"]);
    expect(b.counters).toHaveLength(5);
    const restaurant = b.services.find((s: { prefix: string }) => s.prefix === "T");
    expect(restaurant.strategy).toBe("CAPACITY_MATCH");
    const table3 = b.counters.find((c: { name: string }) => c.name === "Table 3");
    expect(table3).toMatchObject({ capacity: 6, serviceIds: [restaurant.id] });
  });

  it("editing business details keeps the same QR / short code", async () => {
    const before = await app.inject({ method: "GET", url: `/branches/${branchId}/qr-info`, headers: owner.auth });
    const patch = await app.inject({
      method: "PATCH",
      url: `/branches/${branchId}`,
      headers: owner.auth,
      payload: { name: "Sea View Grand", address: "2 Beach Road", openHours: { mon: [["08:00", "22:00"]] } },
    });
    expect(patch.statusCode).toBe(200);
    expect(patch.json().branch).toMatchObject({ name: "Sea View Grand", shortCode, noShowGraceSec: 300 });

    const after = await app.inject({ method: "GET", url: `/branches/${branchId}/qr-info`, headers: owner.auth });
    expect(after.json().qrTarget).toBe(before.json().qrTarget);
    expect(after.json().branchName).toBe("Sea View Grand");
    expect(after.json().qrDataUrl).toMatch(/^data:image\/png;base64,/);
  });

  it("serves the QR as PNG and SVG", async () => {
    const png = await app.inject({ method: "GET", url: `/branches/${branchId}/qr?size=256`, headers: owner.auth });
    expect(png.statusCode).toBe(200);
    expect(png.headers["content-type"]).toBe("image/png");
    expect(png.rawPayload.subarray(0, 4).toString("hex")).toBe("89504e47");

    const svg = await app.inject({ method: "GET", url: `/branches/${branchId}/qr?format=svg&download=true`, headers: owner.auth });
    expect(svg.headers["content-type"]).toContain("image/svg+xml");
    expect(svg.headers["content-disposition"]).toContain(`tokenflow-${shortCode}.svg`);
  });

  it("regenerating the code issues a new one (old posters stop working)", async () => {
    const res = await app.inject({ method: "POST", url: `/branches/${branchId}/regenerate-code`, headers: owner.auth });
    expect(res.statusCode).toBe(200);
    expect(res.json().branch.shortCode).not.toBe(shortCode);
    shortCode = res.json().branch.shortCode;
  });

  it("rejects bad opening hours", async () => {
    const res = await app.inject({
      method: "PATCH",
      url: `/branches/${branchId}`,
      headers: owner.auth,
      payload: { openHours: { mon: [["9am", "18:00"]] } },
    });
    expect(res.statusCode).toBe(400);
  });
});

describe("services", () => {
  it("creates a service with custom fields and rejects a duplicate prefix", async () => {
    const res = await app.inject({
      method: "POST",
      url: `/branches/${branchId}/services`,
      headers: owner.auth,
      payload: {
        name: "Spa booking",
        prefix: "s",
        avgServiceSec: 1800,
        fieldsSchema: [
          { key: "name", label: "Your name", type: "text", required: true },
          { key: "room", label: "Room number", type: "text" },
        ],
      },
    });
    expect(res.statusCode).toBe(201);
    expect(res.json().service).toMatchObject({ prefix: "S", strategy: "FIFO" });

    const dup = await app.inject({
      method: "POST",
      url: `/branches/${branchId}/services`,
      headers: owner.auth,
      payload: { name: "Another", prefix: "S" },
    });
    expect(dup.statusCode).toBe(409);
  });

  it("PATCH changes only the sent fields (no silent reset to defaults)", async () => {
    const list = await app.inject({ method: "GET", url: `/branches/${branchId}/services`, headers: owner.auth });
    const spa = list.json().services.find((s: { prefix: string }) => s.prefix === "S");
    const res = await app.inject({ method: "PATCH", url: `/services/${spa.id}`, headers: owner.auth, payload: { name: "Spa & Wellness" } });
    expect(res.json().service).toMatchObject({ name: "Spa & Wellness", avgServiceSec: 1800, prefix: "S" });
    expect(res.json().service.fieldsSchema).toHaveLength(2);
  });

  it("rejects an invalid custom-field definition", async () => {
    const res = await app.inject({
      method: "POST",
      url: `/branches/${branchId}/services`,
      headers: owner.auth,
      payload: { name: "Bad", prefix: "B", fieldsSchema: [{ key: "1bad key", label: "x", type: "colour" }] },
    });
    expect(res.statusCode).toBe(400);
  });
});

describe("counters", () => {
  it("won't map a counter to a service from another branch", async () => {
    const other = await app.inject({ method: "POST", url: "/branches", headers: owner.auth, payload: { name: "Second", template: "OTHER" } });
    const otherBranch = await app.inject({ method: "GET", url: `/branches/${other.json().branch.id}`, headers: owner.auth });
    const foreignServiceId = otherBranch.json().branch.services[0].id;

    const res = await app.inject({
      method: "POST",
      url: `/branches/${branchId}/counters`,
      headers: owner.auth,
      payload: { name: "Desk X", serviceIds: [foreignServiceId] },
    });
    expect(res.statusCode).toBe(400);
  });

  it("updates the services a counter serves", async () => {
    const b = (await app.inject({ method: "GET", url: `/branches/${branchId}`, headers: owner.auth })).json().branch;
    const reception = b.counters.find((c: { name: string }) => c.name === "Reception 1");
    const allIds = b.services.filter((s: { prefix: string }) => s.prefix !== "T").map((s: { id: string }) => s.id);
    const res = await app.inject({
      method: "PATCH",
      url: `/counters/${reception.id}`,
      headers: owner.auth,
      payload: { serviceIds: allIds, status: "OPEN" },
    });
    expect(res.statusCode).toBe(200);
    expect(res.json().counter.serviceIds.sort()).toEqual([...allIds].sort());
    expect(res.json().counter).toMatchObject({ status: "OPEN", name: "Reception 1" });
  });
});

describe("roles and staff", () => {
  it("staff are pinned to their branch and can only change counter status", async () => {
    const staffEmail = uniqueEmail("staff");
    const created = await app.inject({
      method: "POST",
      url: "/users",
      headers: owner.auth,
      payload: { name: "Desk Staff", email: staffEmail, password: "Password123", role: "STAFF", branchId },
    });
    expect(created.statusCode).toBe(201);
    const staff = await login(app, staffEmail);

    const branches = await app.inject({ method: "GET", url: "/branches", headers: staff });
    expect(branches.json().branches.map((b: { id: string }) => b.id)).toEqual([branchId]);

    const counter = (await app.inject({ method: "GET", url: `/branches/${branchId}/counters`, headers: staff })).json().counters[0];
    expect((await app.inject({ method: "PATCH", url: `/counters/${counter.id}`, headers: staff, payload: { status: "PAUSED" } })).statusCode).toBe(200);
    expect((await app.inject({ method: "PATCH", url: `/counters/${counter.id}`, headers: staff, payload: { name: "Hacked" } })).statusCode).toBe(403);
    expect((await app.inject({ method: "PATCH", url: `/branches/${branchId}`, headers: staff, payload: { name: "Hacked" } })).statusCode).toBe(403);
    expect((await app.inject({ method: "GET", url: "/users", headers: staff })).statusCode).toBe(403);
  });

  it("staff accounts need a branch; managers can't create managers", async () => {
    const noBranch = await app.inject({
      method: "POST",
      url: "/users",
      headers: owner.auth,
      payload: { name: "S", email: uniqueEmail(), password: "Password123", role: "STAFF" },
    });
    expect(noBranch.statusCode).toBe(400);

    const mgrEmail = uniqueEmail("mgr");
    await app.inject({ method: "POST", url: "/users", headers: owner.auth, payload: { name: "M", email: mgrEmail, password: "Password123", role: "MANAGER" } });
    const manager = await login(app, mgrEmail);
    const res = await app.inject({
      method: "POST",
      url: "/users",
      headers: manager,
      payload: { name: "M2", email: uniqueEmail(), password: "Password123", role: "MANAGER" },
    });
    expect(res.statusCode).toBe(403);
  });

  it("deactivating a user locks them out immediately", async () => {
    const email = uniqueEmail("temp");
    const u = await app.inject({ method: "POST", url: "/users", headers: owner.auth, payload: { name: "T", email, password: "Password123", role: "STAFF", branchId } });
    const tempAuth = await login(app, email);
    expect((await app.inject({ method: "GET", url: "/auth/me", headers: tempAuth })).statusCode).toBe(200);
    await app.inject({ method: "DELETE", url: `/users/${u.json().user.id}`, headers: owner.auth });
    expect((await app.inject({ method: "GET", url: "/auth/me", headers: tempAuth })).statusCode).toBe(401);
  });
});

describe("tenant isolation", () => {
  it("another organization can't see or change this one's data (404, not 403)", async () => {
    const intruder = await registerOwner(app, "CLINIC", "Other Clinic");
    const b = (await app.inject({ method: "GET", url: `/branches/${branchId}`, headers: owner.auth })).json().branch;

    const attempts = [
      app.inject({ method: "GET", url: `/branches/${branchId}`, headers: intruder.auth }),
      app.inject({ method: "PATCH", url: `/branches/${branchId}`, headers: intruder.auth, payload: { name: "pwned" } }),
      app.inject({ method: "GET", url: `/branches/${branchId}/qr`, headers: intruder.auth }),
      app.inject({ method: "PATCH", url: `/services/${b.services[0].id}`, headers: intruder.auth, payload: { name: "pwned" } }),
      app.inject({ method: "DELETE", url: `/counters/${b.counters[0].id}`, headers: intruder.auth }),
      app.inject({ method: "POST", url: `/branches/${branchId}/services`, headers: intruder.auth, payload: { name: "x", prefix: "X" } }),
    ];
    for (const res of await Promise.all(attempts)) expect(res.statusCode).toBe(404);

    const list = await app.inject({ method: "GET", url: "/branches", headers: intruder.auth });
    expect(list.json().branches).toHaveLength(0);
    const users = await app.inject({ method: "GET", url: "/users", headers: intruder.auth });
    expect(users.json().users).toHaveLength(1);
  });
});
