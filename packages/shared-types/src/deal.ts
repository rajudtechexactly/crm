import { z } from "zod";

export const DEAL_STATUSES = ["OPEN", "WON", "LOST"] as const;
export type DealStatus = (typeof DEAL_STATUSES)[number];

const isoDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Expected YYYY-MM-DD");

export const dealCreateSchema = z.object({
  title: z.string().trim().min(3, "At least 3 characters").max(140, "At most 140 characters"),
  /// All money in cents/paise. Bounded by JS safe integer (≈ 9×10^15) — far
  /// beyond any realistic deal size; the BigInt math happens server-side.
  valueCents: z.number().int("Must be whole paise/cents").nonnegative("Value can't be negative"),
  currency: z.string().trim().length(3).default("INR"),
  stageId: z.string().uuid("Invalid stageId"),
  contactId: z.string().uuid("Invalid contactId"),
  /// Optional historical link back to the lead this deal originated from.
  leadId: z.string().uuid("Invalid leadId").nullish(),
  /// Defaults to the caller's user id when omitted.
  ownerUserId: z.string().uuid("Invalid ownerUserId").nullish(),
  expectedCloseDate: isoDate.nullish(),
});
export type DealCreateInput = z.infer<typeof dealCreateSchema>;

/// `contactId` is intentionally omitted — once a deal is created the linked
/// party is frozen for audit-trail integrity (re-link by deleting + recreating).
export const dealUpdateSchema = z
  .object({
    title: dealCreateSchema.shape.title.optional(),
    valueCents: dealCreateSchema.shape.valueCents.optional(),
    currency: dealCreateSchema.shape.currency.optional(),
    stageId: dealCreateSchema.shape.stageId.optional(),
    leadId: z.string().uuid("Invalid leadId").nullish(),
    ownerUserId: z.string().uuid("Invalid ownerUserId").optional(),
    expectedCloseDate: isoDate.nullish(),
    /// Optional context to attach to the stage-history row when transitioning.
    note: z.string().trim().max(500).optional(),
  })
  .refine((v) => Object.keys(v).length > 0, {
    message: "At least one field is required",
  });
export type DealUpdateInput = z.infer<typeof dealUpdateSchema>;

const trueish = new Set(["1", "true", "yes", "on"]);

export const dealListQuerySchema = z.object({
  page: z.coerce.number().int().positive().default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  stageId: z.string().uuid().optional(),
  ownerUserId: z.string().uuid().optional(),
  status: z.enum(DEAL_STATUSES).optional(),
  q: z.string().trim().max(100).optional(),
  // Story 10.2 — admin trash toggle. Controller verifies role before wrapping
  // the call in `runIncludeDeleted`. Output stays `boolean | undefined` so FE
  // callers don't have to pass it.
  includeDeleted: z
    .union([z.string(), z.boolean()])
    .optional()
    .transform((v) => {
      if (v === undefined) return undefined;
      if (typeof v === "boolean") return v;
      return trueish.has(v.toLowerCase());
    }),
});
export type DealListQuery = z.infer<typeof dealListQuerySchema>;

export type DealStageDTO = {
  id: string;
  name: string;
  position: number;
  probability: number;
  isWon: boolean;
  isLost: boolean;
  isActive: boolean;
};

export type DealStageHistoryEntry = {
  id: string;
  fromStageId: string | null;
  fromStageName: string | null;
  toStageId: string;
  toStageName: string;
  movedByUserId: string;
  movedByName: string | null;
  note: string | null;
  createdAt: string;
};

/// `valueCents` and `weightedValueCents` are STRINGS on the wire so BigInt
/// precision survives JSON. FE callers should treat them as opaque integers
/// (for display: pass through `formatRupees`).
export type DealListItem = {
  id: string;
  title: string;
  valueCents: string;
  currency: string;
  weightedValueCents: string;
  stageId: string;
  stageName: string;
  stageProbability: number;
  status: DealStatus;
  ownerUserId: string;
  ownerName: string | null;
  ownerEmail: string;
  contactId: string;
  contactName: string;
  expectedCloseDate: string | null;
  actualCloseDate: string | null;
  // Story 10.2 — populated for soft-deleted rows surfaced via the trash view.
  deletedAt: string | null;
  deletedByUserId: string | null;
  updatedAt: string;
};

export type DealDetail = DealListItem & {
  leadId: string | null;
  createdByUserId: string;
  createdAt: string;
  history: DealStageHistoryEntry[];
};

export type PaginatedDeals = {
  rows: DealListItem[];
  meta: { page: number; limit: number; total: number };
};

export type DealConvertToInvoiceResponse = {
  invoiceId: string;
};
