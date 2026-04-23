import { z } from "zod";

// Reusable param schemas for `:id` style routes. Without these, a malformed
// UUID flows straight to Prisma which throws PrismaClientKnownRequestError
// and surfaces as a 500. Catching it here yields the right answer (400
// VALIDATION_ERROR with `{ field: 'id' }`) instead of leaking infra detail.

export const uuidIdParamSchema = z.object({
  id: z.string().uuid("Invalid id"),
});

export const uuidLeadIdParamSchema = z.object({
  leadId: z.string().uuid("Invalid leadId"),
});

export const uuidLeadActivityParamsSchema = z.object({
  leadId: z.string().uuid("Invalid leadId"),
  activityId: z.string().uuid("Invalid activityId"),
});
