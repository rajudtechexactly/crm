import { z } from "zod";

const trueish = new Set(["1", "true", "yes", "on"]);

const optionalTrimmedString = (max: number) =>
  z
    .string()
    .trim()
    .max(max, `At most ${max} characters`)
    .optional()
    .or(z.literal("").transform(() => undefined));

const optionalEmail = z
  .string()
  .trim()
  .toLowerCase()
  .email("Invalid email")
  .optional()
  .or(z.literal("").transform(() => undefined));

export const contactCreateSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, "Name is required")
    .max(120, "At most 120 characters"),
  email: optionalEmail,
  phone: optionalTrimmedString(40),
  company: optionalTrimmedString(120),
  leadId: z.string().uuid().nullish(),
  notes: optionalTrimmedString(2000),
});

export type ContactCreateInput = z.infer<typeof contactCreateSchema>;

export const contactUpdateSchema = contactCreateSchema.partial();
export type ContactUpdateInput = z.infer<typeof contactUpdateSchema>;

export const contactListQuerySchema = z.object({
  page: z.coerce.number().int().positive().default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  q: z.string().trim().max(200).optional(),
  leadId: z.string().uuid().optional(),
  sort: z.enum(["createdAt", "name"]).default("createdAt"),
  order: z.enum(["asc", "desc"]).default("desc"),
  // Story 10.2 — admin trash toggle. See lead.ts for output-type rationale.
  includeDeleted: z
    .union([z.string(), z.boolean()])
    .optional()
    .transform((v) => {
      if (v === undefined) return undefined;
      if (typeof v === "boolean") return v;
      return trueish.has(v.toLowerCase());
    }),
});

export type ContactListQuery = z.infer<typeof contactListQuerySchema>;

export type Contact = {
  id: string;
  tenantId: string;
  name: string;
  email: string | null;
  phone: string | null;
  company: string | null;
  leadId: string | null;
  createdByUserId: string;
  notes: string | null;
  // Story 10.2 — populated for soft-deleted rows surfaced via the trash view.
  deletedAt: string | null;
  deletedByUserId: string | null;
  createdAt: string;
  updatedAt: string;
};

/** Shape carried in `error.meta` when the API rejects a duplicate-email create. */
export type DuplicateContactMeta = {
  existingContactId: string;
  existingName: string;
};
