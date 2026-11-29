import { createHmac, randomBytes } from "node:crypto";
import bcrypt from "bcryptjs";
import { SignJWT, jwtVerify } from "jose";
import type { Role } from "@tokenflow/db";
import { config } from "../config";

const accessKey = new TextEncoder().encode(config.JWT_ACCESS_SECRET);
const ISSUER = "tokenflow";

export interface AccessClaims {
  sub: string; // user id
  org: string; // organization id (tenant)
  role: Role;
  br: string | null; // branch restriction for STAFF / DISPLAY
}

export async function signAccessToken(claims: AccessClaims): Promise<string> {
  return new SignJWT({ org: claims.org, role: claims.role, br: claims.br })
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(claims.sub)
    .setIssuer(ISSUER)
    .setIssuedAt()
    .setExpirationTime(config.JWT_ACCESS_TTL)
    .sign(accessKey);
}

export async function verifyAccessToken(token: string): Promise<AccessClaims> {
  const { payload } = await jwtVerify(token, accessKey, { issuer: ISSUER, algorithms: ["HS256"] });
  return {
    sub: payload.sub!,
    org: payload.org as string,
    role: payload.role as Role,
    br: (payload.br as string | null) ?? null,
  };
}

/** Refresh tokens are opaque random strings; only their hash is stored. */
export function newRefreshToken(): { token: string; hash: string } {
  const token = randomBytes(32).toString("base64url");
  return { token, hash: hashRefreshToken(token) };
}

export function hashRefreshToken(token: string): string {
  // HMAC with the refresh secret: a DB leak alone cannot be turned into valid sessions.
  return createHmac("sha256", config.JWT_REFRESH_SECRET).update(token).digest("hex");
}

export const hashPassword = (password: string) => bcrypt.hash(password, 11);
export const verifyPassword = (password: string, hash: string) => bcrypt.compare(password, hash);

// Constant-ish time for unknown emails (prevents user enumeration via timing).
const DUMMY_HASH = bcrypt.hashSync("dummy-password-for-timing", 11);
export const burnPasswordCheck = (password: string) => bcrypt.compare(password, DUMMY_HASH);
