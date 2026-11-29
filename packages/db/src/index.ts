import { PrismaClient } from "@prisma/client";

export * from "@prisma/client";

// Reuse one client per process (avoids exhausting connections in dev hot-reload).
const globalForPrisma = globalThis as unknown as { __tokenflowPrisma?: PrismaClient };

export const prisma: PrismaClient =
  globalForPrisma.__tokenflowPrisma ??
  new PrismaClient({
    log: process.env.PRISMA_LOG === "1" ? ["query", "warn", "error"] : ["warn", "error"],
  });

if (process.env.NODE_ENV !== "production") {
  globalForPrisma.__tokenflowPrisma = prisma;
}

/** Active (not finished) token states. Mirrors the partial unique index in SQL. */
export const ACTIVE_TOKEN_STATUSES = ["WAITING", "CALLED", "SERVING"] as const;
