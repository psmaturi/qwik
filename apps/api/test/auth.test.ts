import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import { prisma } from "@tokenflow/db";
import { hashRefreshToken } from "../src/lib/auth";
import { cookieFrom, makeApp, registerOwner, uniqueEmail } from "./helpers";

let app: FastifyInstance;
beforeAll(async () => {
  app = await makeApp();
});
afterAll(async () => {
  await app.close();
});

const refresh = (cookie: string) =>
  app.inject({ method: "POST", url: "/auth/refresh", cookies: { tf_rt: cookie } });

describe("auth", () => {
  it("registers a business owner and returns a profile", async () => {
    const owner = await registerOwner(app, "HOTEL", "Sea View Hotel");
    const me = await app.inject({ method: "GET", url: "/auth/me", headers: owner.auth });
    expect(me.statusCode).toBe(200);
    expect(me.json().user).toMatchObject({ role: "OWNER", email: owner.email, org: { name: "Sea View Hotel", type: "HOTEL" } });
    expect(owner.refresh).toBeTruthy();
  });

  it("rejects a duplicate email with 409", async () => {
    const owner = await registerOwner(app);
    const res = await app.inject({
      method: "POST",
      url: "/auth/register",
      payload: { orgName: "Another", name: "X", email: owner.email, password: "Password123" },
    });
    expect(res.statusCode).toBe(409);
  });

  it("validates input with a 400 and field details", async () => {
    const res = await app.inject({
      method: "POST",
      url: "/auth/register",
      payload: { orgName: "A", name: "", email: "not-an-email", password: "short" },
    });
    expect(res.statusCode).toBe(400);
    expect(res.json().error.code).toBe("VALIDATION_ERROR");
    expect(Object.keys(res.json().error.details.fieldErrors)).toEqual(expect.arrayContaining(["email", "password"]));
  });

  it("logs in, and gives the same error for wrong password and unknown email", async () => {
    const owner = await registerOwner(app);
    const ok = await app.inject({ method: "POST", url: "/auth/login", payload: { email: owner.email, password: "Password123" } });
    expect(ok.statusCode).toBe(200);

    const wrongPw = await app.inject({ method: "POST", url: "/auth/login", payload: { email: owner.email, password: "nope-nope" } });
    const noUser = await app.inject({ method: "POST", url: "/auth/login", payload: { email: uniqueEmail(), password: "nope-nope" } });
    expect(wrongPw.statusCode).toBe(401);
    expect(noUser.statusCode).toBe(401);
    expect(wrongPw.json().error.message).toBe(noUser.json().error.message);
  });

  it("requires a bearer token on protected routes", async () => {
    expect((await app.inject({ method: "GET", url: "/auth/me" })).statusCode).toBe(401);
    const bad = await app.inject({ method: "GET", url: "/auth/me", headers: { authorization: "Bearer garbage" } });
    expect(bad.statusCode).toBe(401);
  });

  it("rotates refresh tokens; a late replay of an old one revokes everything", async () => {
    const owner = await registerOwner(app);

    const r1 = await refresh(owner.refresh);
    expect(r1.statusCode).toBe(200);
    const second = cookieFrom(r1, "tf_rt")!;
    expect(second).not.toBe(owner.refresh);

    // A replay seconds later (two tabs racing) is refused, but doesn't log everyone out.
    expect((await refresh(owner.refresh)).statusCode).toBe(401);
    const r2 = await refresh(second);
    expect(r2.statusCode).toBe(200);
    const third = cookieFrom(r2, "tf_rt")!;

    // A replay long after rotation = theft signal: every session of the user is revoked.
    await prisma.session.updateMany({ where: { tokenHash: hashRefreshToken(owner.refresh) }, data: { revokedAt: new Date(Date.now() - 120_000) } });
    expect((await refresh(owner.refresh)).statusCode).toBe(401);
    expect((await refresh(third)).statusCode).toBe(401);
  });

  it("logout revokes the refresh token", async () => {
    const owner = await registerOwner(app);
    const out = await app.inject({ method: "POST", url: "/auth/logout", cookies: { tf_rt: owner.refresh } });
    expect(out.statusCode).toBe(204);
    expect((await refresh(owner.refresh)).statusCode).toBe(401);
  });
});
