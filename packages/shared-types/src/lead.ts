import { z } from "zod";
import type { Role } from "./auth.js";

export const LEAD_STATUSES = ["NEW", "CONTACTED", "QUALIFIED", "LOST"] as const;
export type LeadStatus = (typeof LEAD_STATUSES)[number];

export const LEAD_SORT_FIELDS = ["createdAt", "name", "status"] as const;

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

export const leadCreateSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, "Name is required")
    .max(120, "At most 120 characters"),
  email: optionalEmail,
  phone: optionalTrimmedString(40),
  company: optionalTrimmedString(120),
  source: optionalTrimmedString(80),
  status: z.enum(LEAD_STATUSES).optional(),
  assigneeId: z.string().uuid("Invalid assignee").nullish(),
  notes: optionalTrimmedString(2000),
});

export type LeadCreateInput = z.infer<typeof leadCreateSchema>;

export const leadUpdateSchema = leadCreateSchema.partial();
export type LeadUpdateInput = z.infer<typeof leadUpdateSchema>;

export const leadAssignSchema = z.object({
  assigneeId: z.string().uuid("Invalid assignee").nullable(),
});
export type LeadAssignInput = z.infer<typeof leadAssignSchema>;

const trueish = new Set(["1", "true", "yes", "on"]);

export const leadListQuerySchema = z.object({
  page: z.coerce.number().int().positive().default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  q: z.string().trim().max(200).optional(),
  status: z.enum(LEAD_STATUSES).optional(),
  // Accepts a uuid, the literal "me", or the literal "unassigned".
  assigneeId: z
    .union([z.string().uuid(), z.literal("me"), z.literal("unassigned")])
    .optional(),
  mine: z
    .union([z.string(), z.boolean()])
    .optional()
    .transform((v) => {
      if (typeof v === "boolean") return v;
      if (typeof v === "string") return trueish.has(v.toLowerCase());
      return false;
    }),
  sort: z
    .enum(["createdAt", "name", "status"])
    .default("createdAt"),
  order: z.enum(["asc", "desc"]).default("desc"),
  // Story 10.2 — admin trash toggle. Controller validates ADMIN+ before
  // wrapping the call in `runIncludeDeleted`. Output type stays `boolean |
  // undefined` so FE callers don't have to pass it; the controller uses the
  // `isIncludeDeletedFlag` helper to coerce.
  includeDeleted: z
    .union([z.string(), z.boolean()])
    .optional()
    .transform((v) => {
      if (v === undefined) return undefined;
      if (typeof v === "boolean") return v;
      return trueish.has(v.toLowerCase());
    }),
});

export type LeadListQuery = z.infer<typeof leadListQuerySchema>;

export type Lead = {
  id: string;
  tenantId: string;
  name: string;
  email: string | null;
  phone: string | null;
  company: string | null;
  source: string | null;
  status: LeadStatus;
  assigneeId: string | null;
  createdByUserId: string;
  convertedContactId: string | null;
  notes: string | null;
  // Story 10.2 — populated for soft-deleted rows surfaced via the trash view.
  deletedAt: string | null;
  deletedByUserId: string | null;
  createdAt: string;
  updatedAt: string;
};

export type MemberDTO = {
  id: string;
  email: string;
  name: string | null;
  role: Role;
  // Story 15.1 — extended for the Team Management page. All additive: every
  // existing consumer (leads-assignee picker, etc.) ignores the new fields.
  phoneNumber?: string | null;
  isVerified?: boolean;
  createdAt?: string;
  /** ISO8601 — present and non-null only on rows fetched with includeDeleted. */
  deletedAt?: string | null;
  deletedByUserId?: string | null;
};

export type UpdateMemberInput = {
  name?: string;
  role?: Role;
};

export type PageMeta = {
  page: number;
  limit: number;
  total: number;
};

export type LeadListItem = Lead & {
  assignee: MemberDTO | null;
  createdBy: Pick<MemberDTO, "id" | "email"> | null;
};
