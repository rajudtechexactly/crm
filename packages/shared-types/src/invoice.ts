import { z } from "zod";

export const INVOICE_STATUSES = [
  "DRAFT",
  "SENT",
  "PAID",
  "CANCELLED",
  "OVERDUE",
] as const;
export type InvoiceStatus = (typeof INVOICE_STATUSES)[number];

export const TAX_TYPES = ["INTRA_STATE", "INTER_STATE"] as const;
export type TaxType = (typeof TAX_TYPES)[number];

export const INVOICE_MAX_LINE_ITEMS = 200;

/**
 * Line items use the **cents-only** contract: `unitPriceCents` is an integer
 * number of paise/cents, `quantity` is a string (Decimal(12,3)) so the
 * frontend can send "1.5" or "0.25" without floating-point drift. The server
 * recomputes every total server-side; FE-supplied totals are ignored.
 */
export const invoiceLineSchema = z.object({
  description: z
    .string()
    .trim()
    .min(1, "Description is required")
    .max(500, "At most 500 characters"),
  quantity: z
    .string()
    .trim()
    .regex(/^\d+(\.\d{1,3})?$/, "Quantity must be a positive number with up to 3 decimals")
    .refine((s) => Number(s) > 0, "Quantity must be > 0"),
  unitPriceCents: z
    .number()
    .int("Must be whole paise/cents")
    .nonnegative("Unit price can't be negative"),
  taxRatePercent: z
    .number()
    .min(0, "Tax rate can't be negative")
    .max(100, "Tax rate can't exceed 100"),
});
export type InvoiceLineInput = z.infer<typeof invoiceLineSchema>;

const customerSnapshotSchema = z.object({
  name: z.string().trim().min(1).max(120),
  email: z.string().trim().toLowerCase().email().optional().or(z.literal("").transform(() => undefined)),
  address: z.string().trim().max(500).optional().or(z.literal("").transform(() => undefined)),
  gstin: z.string().trim().toUpperCase().max(15).optional().or(z.literal("").transform(() => undefined)),
});
export type CustomerSnapshot = z.infer<typeof customerSnapshotSchema>;

/** ISO `yyyy-mm-dd` from the `<input type=date>` / Postman. */
const isoDateSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Expected YYYY-MM-DD");

export const invoiceCreateSchema = z.object({
  contactId: z.string().uuid().nullish(),
  customerSnapshot: customerSnapshotSchema,
  issueDate: isoDateSchema,
  dueDate: isoDateSchema.nullish(),
  currency: z.string().trim().length(3).default("INR"),
  notes: z.string().trim().max(2000).optional(),
  lines: z
    .array(invoiceLineSchema)
    .min(1, "At least one line item is required")
    .max(INVOICE_MAX_LINE_ITEMS, `At most ${INVOICE_MAX_LINE_ITEMS} line items`),
});
export type InvoiceCreateInput = z.infer<typeof invoiceCreateSchema>;

/**
 * Full-replace semantics for `lines` when provided — the service wipes
 * existing line items and inserts the new ones inside a tx. Simpler and
 * cheaper than diffing by id for an MVP.
 */
export const invoiceUpdateSchema = z.object({
  customerSnapshot: customerSnapshotSchema.optional(),
  contactId: z.string().uuid().nullish(),
  issueDate: isoDateSchema.optional(),
  dueDate: isoDateSchema.nullish(),
  currency: z.string().trim().length(3).optional(),
  notes: z.string().trim().max(2000).nullish(),
  lines: z
    .array(invoiceLineSchema)
    .min(1, "At least one line item is required")
    .max(INVOICE_MAX_LINE_ITEMS, `At most ${INVOICE_MAX_LINE_ITEMS} line items`)
    .optional(),
  /** Allowed transitions handled server-side (DRAFT → SENT, etc.). */
  status: z.enum(INVOICE_STATUSES).optional(),
});
export type InvoiceUpdateInput = z.infer<typeof invoiceUpdateSchema>;

export const invoiceListQuerySchema = z.object({
  page: z.coerce.number().int().positive().default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  q: z.string().trim().max(200).optional(),
  status: z.enum(INVOICE_STATUSES).optional(),
  contactId: z.string().uuid().optional(),
  sort: z.enum(["issueDate", "number", "totalCents"]).default("issueDate"),
  order: z.enum(["asc", "desc"]).default("desc"),
});
export type InvoiceListQuery = z.infer<typeof invoiceListQuerySchema>;

export type InvoiceLineDTO = {
  id: string;
  position: number;
  description: string;
  quantity: string;
  unitPriceCents: number;
  taxRatePercent: string;
  lineSubtotalCents: number;
  lineTaxCents: number;
  /** GST split (Story 4.2). One of cgst+sgst OR igst is non-zero per line. */
  lineCgstCents: number;
  lineSgstCents: number;
  lineIgstCents: number;
  lineTotalCents: number;
};

export type InvoiceActorRef = {
  id: string;
  email: string;
  name: string | null;
};

export type Invoice = {
  id: string;
  tenantId: string;
  number: string;
  numberSeq: number;
  year: number;
  status: InvoiceStatus;
  contactId: string | null;
  customerSnapshot: CustomerSnapshot;
  issueDate: string;
  dueDate: string | null;
  currency: string;
  notes: string | null;
  subtotalCents: number;
  taxCents: number;
  totalCents: number;
  /** Story 8.1+8.2 — running total of payments. `balance = totalCents - paidCents`. */
  paidCents: number;
  /** GST snapshot (Story 4.2) — frozen at issue time. */
  taxType: TaxType;
  tenantStateCode: string;
  customerStateCode: string | null;
  cgstCents: number;
  sgstCents: number;
  igstCents: number;
  lines: InvoiceLineDTO[];
  createdBy: InvoiceActorRef | null;
  sentAt: string | null;
  createdAt: string;
  updatedAt: string;
};
