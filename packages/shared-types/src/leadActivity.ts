import { z } from "zod";

export const LEAD_ACTIVITY_TYPES = ["NOTE", "CALL", "MEETING"] as const;
export type LeadActivityType = (typeof LEAD_ACTIVITY_TYPES)[number];

export const leadActivityCreateSchema = z.object({
  type: z.enum(LEAD_ACTIVITY_TYPES),
  body: z
    .string()
    .trim()
    .min(1, "Body is required")
    .max(4000, "At most 4000 characters"),
  // Optional ISO timestamp; defaults to NOW server-side. Lets users back-date
  // a call they forgot to log.
  occurredAt: z
    .string()
    .datetime({ offset: true, message: "Invalid date/time" })
    .optional(),
});

export type LeadActivityCreateInput = z.infer<typeof leadActivityCreateSchema>;

const trueish = new Set(["1", "true", "yes", "on"]);

export const leadActivityListQuerySchema = z.object({
  // ADMIN+ can opt in to soft-deleted rows. Non-ADMIN callers always get the
  // visible-only list regardless of what they pass.
  includeDeleted: z
    .union([z.string(), z.boolean()])
    .optional()
    .transform((v) => {
      if (typeof v === "boolean") return v;
      if (typeof v === "string") return trueish.has(v.toLowerCase());
      return false;
    }),
});

export type LeadActivityListQuery = z.infer<typeof leadActivityListQuerySchema>;

export type LeadActivityActorRef = {
  id: string;
  email: string;
  name: string | null;
};

export type LeadActivity = {
  id: string;
  tenantId: string;
  leadId: string;
  type: LeadActivityType;
  body: string;
  occurredAt: string;
  createdByUserId: string;
  createdBy: LeadActivityActorRef | null;
  deletedAt: string | null;
  deletedByUserId: string | null;
  deletedBy: LeadActivityActorRef | null;
  createdAt: string;
  updatedAt: string;
};
