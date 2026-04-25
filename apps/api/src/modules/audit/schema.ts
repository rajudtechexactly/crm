import { z } from "zod";

export const auditListQuerySchema = z.object({
  actorUserId: z.string().uuid().optional(),
  entityType: z.enum(["INVOICE", "PAYMENT", "USER"]).optional(),
  entityId: z.string().uuid().optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(25),
});

export type AuditListQuery = z.infer<typeof auditListQuerySchema>;
