import { z } from "zod";

/**
 * Custom fields a service asks for when someone joins.
 * Stored in services.fieldsSchema; the WhatsApp bot and the web join form
 * both render questions from this list, and the API validates answers with it.
 */
export const fieldTypeSchema = z.enum(["text", "number", "phone", "select"]);
export type FieldType = z.infer<typeof fieldTypeSchema>;

export const fieldDefSchema = z.object({
  key: z
    .string()
    .min(1)
    .max(40)
    .regex(/^[a-zA-Z][a-zA-Z0-9_]*$/, "key must be alphanumeric"),
  label: z.string().min(1).max(80),
  type: fieldTypeSchema,
  required: z.boolean().default(false),
  options: z.array(z.string().min(1).max(60)).max(20).optional(),
  min: z.number().int().optional(),
  max: z.number().int().optional(),
  // Special: "partySize" is copied to tokens.partySize for capacity matching.
});
export type FieldDef = z.infer<typeof fieldDefSchema>;

export const fieldsSchemaSchema = z.array(fieldDefSchema).max(15);

/** Build a zod validator for a service's custom-field answers. */
export function buildAnswersValidator(fields: FieldDef[]) {
  const shape: Record<string, z.ZodTypeAny> = {};
  for (const f of fields) {
    let v: z.ZodTypeAny;
    switch (f.type) {
      case "number": {
        let n = z.coerce.number().int();
        if (f.min !== undefined) n = n.min(f.min);
        if (f.max !== undefined) n = n.max(f.max);
        v = n;
        break;
      }
      case "phone":
        v = z
          .string()
          .trim()
          .regex(/^\+?[0-9]{8,15}$/, "invalid phone number");
        break;
      case "select":
        v = z.enum((f.options ?? []) as [string, ...string[]]);
        break;
      default:
        v = z.string().trim().min(1).max(200);
    }
    shape[f.key] = f.required ? v : v.optional();
  }
  return z.object(shape).strip();
}
