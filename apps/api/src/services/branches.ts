import { Prisma, prisma } from "@tokenflow/db";
import { BUSINESS_TEMPLATES, generateBranchShortCode, type OrgTypeKey } from "@tokenflow/shared";
import { AppError } from "../lib/errors";

const MAX_CODE_ATTEMPTS = 8;

function isShortCodeCollision(err: unknown): boolean {
  return (
    err instanceof Prisma.PrismaClientKnownRequestError &&
    err.code === "P2002" &&
    JSON.stringify(err.meta ?? {}).includes("shortCode")
  );
}

/** Runs `fn` with fresh random short codes until one is unique (31^4 ≈ 923k codes, then grows). */
export async function withUniqueShortCode<T>(fn: (code: string) => Promise<T>): Promise<T> {
  for (let attempt = 0; attempt < MAX_CODE_ATTEMPTS; attempt++) {
    // After a few collisions, use a longer code.
    const code = generateBranchShortCode(attempt < 4 ? 4 : 6);
    try {
      return await fn(code);
    } catch (err) {
      if (!isShortCodeCollision(err)) throw err;
    }
  }
  throw new AppError(503, "CODE_EXHAUSTED", "Could not allocate a branch code, please retry");
}

export interface CreateBranchInput {
  name: string;
  address?: string | null;
  timezone: string;
  openHours: Prisma.InputJsonValue;
  isOpen: boolean;
  noShowGraceSec: number;
  almostTurnThreshold: number;
  template?: OrgTypeKey;
}

/** Creates a branch; with `template`, also creates its services, counters and their mapping. */
export async function createBranch(orgId: string, input: CreateBranchInput) {
  const { template, ...data } = input;
  return withUniqueShortCode((shortCode) =>
    prisma.$transaction(async (tx) => {
      const branch = await tx.branch.create({ data: { ...data, orgId, shortCode } });
      if (!template) return branch;

      const tpl = BUSINESS_TEMPLATES[template];
      const idByPrefix = new Map<string, string>();
      for (const [i, s] of tpl.services.entries()) {
        const svc = await tx.service.create({
          data: {
            orgId,
            branchId: branch.id,
            name: s.name,
            prefix: s.prefix,
            avgServiceSec: s.avgServiceSec,
            strategy: s.strategy,
            fieldsSchema: s.fields as unknown as Prisma.InputJsonValue,
            sortOrder: i,
          },
        });
        idByPrefix.set(s.prefix, svc.id);
      }
      for (const [i, c] of tpl.counters.entries()) {
        await tx.counter.create({
          data: {
            orgId,
            branchId: branch.id,
            name: c.name,
            capacity: c.capacity,
            sortOrder: i,
            services: {
              create: c.serves
                .map((p) => idByPrefix.get(p))
                .filter((id): id is string => Boolean(id))
                .map((serviceId) => ({ serviceId })),
            },
          },
        });
      }
      return branch;
    }),
  );
}
