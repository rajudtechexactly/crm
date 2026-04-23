import { z } from "zod";

export const PAYMENT_METHODS = [
  "CASH",
  "CHEQUE",
  "UPI",
  "BANK_TRANSFER",
  "STRIPE",
] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];

export const PAYMENT_STATUSES = ["SUCCEEDED", "REFUNDED"] as const;
export type PaymentStatus = (typeof PAYMENT_STATUSES)[number];

const isoDateTime = z.string().refine((s) => !Number.isNaN(Date.parse(s)), {
  message: "Expected an ISO date/time string",
});

/// Manual payment entry payload. Stripe payments don't go through this schema —
/// they're constructed server-side from the verified webhook event.
/// `STRIPE` is excluded from the manual `method` enum so users can't fake one.
export const paymentRecordSchema = z.object({
  amountCents: z.number().int("Must be whole paise/cents").positive("Must be > 0"),
  method: z.enum(["CASH", "CHEQUE", "UPI", "BANK_TRANSFER"]),
  paidAt: isoDateTime,
  reference: z.string().trim().max(120).optional().or(z.literal("").transform(() => undefined)),
  note: z.string().trim().max(500).optional().or(z.literal("").transform(() => undefined)),
});
export type PaymentRecordInput = z.infer<typeof paymentRecordSchema>;

/// `amountCents` is a STRING on the wire (BigInt-safety; matches deals).
export type PaymentDTO = {
  id: string;
  invoiceId: string;
  amountCents: string;
  currency: string;
  method: PaymentMethod;
  status: PaymentStatus;
  externalProvider: string | null;
  externalId: string | null;
  reference: string | null;
  note: string | null;
  paidAt: string;
  recordedByUserId: string | null;
  createdAt: string;
};

export type PaymentLinkResponse = {
  url: string;
};
