import { z } from "zod";
import { fieldsSchemaSchema } from "@tokenflow/shared";

/**
 * PATCH schema from a create schema: every field optional and NO defaults.
 * (zod 4 applies .default() even inside .partial(), which would silently reset
 * fields the client did not send.)
 */
export function patchOf<T extends z.ZodRawShape>(o: z.ZodObject<T>) {
  const shape: Record<string, z.ZodTypeAny> = {};
  for (const [k, v] of Object.entries(o.shape)) {
    shape[k] = (v instanceof z.ZodDefault ? (v.unwrap() as z.ZodTypeAny) : (v as z.ZodTypeAny)).optional();
  }
  return z.object(shape) as unknown as z.ZodObject<{ [K in keyof T]: z.ZodOptional<T[K]> }>;
}

export const idParam = z.object({ id: z.string().min(1).max(40) });
export const branchIdParam = z.object({ branchId: z.string().min(1).max(40) });

const hhmm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Use HH:MM (24h)");
const day = z.array(z.tuple([hhmm, hhmm])).max(4);
export const openHoursSchema = z
  .object({ mon: day, tue: day, wed: day, thu: day, fri: day, sat: day, sun: day })
  .partial();

const timezone = z.string().refine((tz) => {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}, "Unknown timezone");

export const orgTypeSchema = z.enum(["CLINIC", "BANK", "SALON", "RESTAURANT", "HOTEL", "GOVERNMENT", "OTHER"]);

export const branchBody = z.object({
  name: z.string().trim().min(2).max(100),
  address: z.string().trim().max(300).nullish(),
  timezone: timezone.default("Asia/Kolkata"),
  openHours: openHoursSchema.default({}),
  isOpen: z.boolean().default(true),
  noShowGraceSec: z.number().int().min(30).max(3600).default(300),
  almostTurnThreshold: z.number().int().min(0).max(20).default(2),
});

export const createBranchBody = branchBody.extend({
  /** Optional: pre-fill services + counters from a business template. */
  template: orgTypeSchema.optional(),
});

export const updateBranchBody = patchOf(branchBody);

export const strategySchema = z.enum(["FIFO", "PRIORITY", "CAPACITY_MATCH"]);

export const serviceBody = z.object({
  name: z.string().trim().min(1).max(80),
  description: z.string().trim().max(300).nullish(),
  prefix: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z]{1,3}$/, "Prefix must be 1-3 letters"),
  avgServiceSec: z.number().int().min(30).max(4 * 3600).default(300),
  maxQueue: z.number().int().min(1).max(10_000).nullish(),
  fieldsSchema: fieldsSchemaSchema.default([]),
  strategy: strategySchema.default("FIFO"),
  priorityBurst: z.number().int().min(1).max(10).default(2),
  maxPassOver: z.number().int().min(1).max(20).default(3),
  isActive: z.boolean().default(true),
  sortOrder: z.number().int().min(0).max(1000).default(0),
});
export const updateServiceBody = patchOf(serviceBody);

export const counterStatusSchema = z.enum(["OPEN", "PAUSED", "CLOSED"]);

export const counterBody = z.object({
  name: z.string().trim().min(1).max(60),
  capacity: z.number().int().min(1).max(50).default(1),
  status: counterStatusSchema.default("CLOSED"),
  serviceIds: z.array(z.string().min(1)).max(50).default([]),
  assignedUserId: z.string().min(1).nullish(),
  sortOrder: z.number().int().min(0).max(1000).default(0),
});
export const updateCounterBody = patchOf(counterBody);

export const roleSchema = z.enum(["OWNER", "MANAGER", "STAFF", "DISPLAY"]);
