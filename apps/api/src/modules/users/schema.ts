import { z } from "zod";

export {
  inviteSchema,
  acceptInviteSchema,
  profileUpdateSchema,
} from "@crm/shared-types";

// Story 15.1 — admin edit of another member.
const nameRule = z
  .string()
  .trim()
  .min(2, "At least 2 characters")
  .max(120, "At most 120 characters");

export const updateMemberSchema = z
  .object({
    name: nameRule.optional(),
    role: z.enum(["OWNER", "ADMIN", "MEMBER"]).optional(),
  })
  .refine(
    (v) => v.name !== undefined || v.role !== undefined,
    { message: "At least one of name or role is required" },
  );

export type UpdateMemberBody = z.infer<typeof updateMemberSchema>;
