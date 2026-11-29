import { randomUUID } from "node:crypto";
import type { FastifyInstance, LightMyRequestResponse } from "fastify";
import { buildApp } from "../src/app";

export async function makeApp(): Promise<FastifyInstance> {
  const app = await buildApp();
  await app.ready();
  return app;
}

export const uniqueEmail = (tag = "user") => `${tag}-${randomUUID().slice(0, 8)}@test.tokenflow.dev`;

export function cookieFrom(res: LightMyRequestResponse, name: string): string | undefined {
  const c = res.cookies.find((x) => x.name === name);
  return c?.value || undefined;
}

export interface Owner {
  token: string;
  refresh: string;
  orgId: string;
  email: string;
  auth: { authorization: string };
}

export async function registerOwner(app: FastifyInstance, orgType = "OTHER", orgName = "Test Org"): Promise<Owner> {
  const email = uniqueEmail("owner");
  const res = await app.inject({
    method: "POST",
    url: "/auth/register",
    payload: { orgName, orgType, name: "Owner", email, password: "Password123" },
  });
  if (res.statusCode !== 201) throw new Error(`register failed: ${res.statusCode} ${res.body}`);
  const body = res.json();
  return {
    token: body.accessToken,
    refresh: cookieFrom(res, "tf_rt")!,
    orgId: body.user.org.id,
    email,
    auth: { authorization: `Bearer ${body.accessToken}` },
  };
}

export async function login(app: FastifyInstance, email: string, password = "Password123") {
  const res = await app.inject({ method: "POST", url: "/auth/login", payload: { email, password } });
  if (res.statusCode !== 200) throw new Error(`login failed: ${res.statusCode} ${res.body}`);
  return { authorization: `Bearer ${res.json().accessToken}` };
}

let phoneSeq = Math.floor(Math.random() * 1_000_000);
/** Unique Indian mobile number per call (tests never collide). */
export const uniquePhone = () => `+9170${String(phoneSeq++).padStart(8, "0")}`;

export interface BranchSetup {
  id: string;
  shortCode: string;
  services: { id: string; prefix: string; name: string }[];
  counters: { id: string; name: string; capacity: number }[];
}

/** Creates a branch from a template and opens all its counters. */
export async function setupBranch(app: FastifyInstance, owner: Owner, template = "OTHER"): Promise<BranchSetup> {
  const res = await app.inject({ method: "POST", url: "/branches", headers: owner.auth, payload: { name: `Branch ${template}`, template } });
  if (res.statusCode !== 201) throw new Error(`branch failed: ${res.body}`);
  const id = res.json().branch.id as string;
  const full = (await app.inject({ method: "GET", url: `/branches/${id}`, headers: owner.auth })).json().branch;
  for (const c of full.counters) {
    await app.inject({ method: "PATCH", url: `/counters/${c.id}`, headers: owner.auth, payload: { status: "OPEN" } });
  }
  return { id, shortCode: full.shortCode, services: full.services, counters: full.counters };
}

export async function webJoin(app: FastifyInstance, shortCode: string, serviceId: string, extra: Record<string, unknown> = {}) {
  const res = await app.inject({
    method: "POST",
    url: `/public/b/${shortCode}/tokens`,
    payload: { serviceId, name: "Guest", phone: uniquePhone(), ...extra },
  });
  if (res.statusCode !== 201 && res.statusCode !== 200) throw new Error(`join failed: ${res.statusCode} ${res.body}`);
  return res.json() as { slug: string; displayCode: string; created: boolean };
}
