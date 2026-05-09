import { z } from "zod";

export { inviteSchema, acceptInviteSchema } from "@crm/shared-types";
export type {
  InviteInput,
  AcceptInviteInput,
  InviteInfo,
  UpdateMemberInput,
} from "@crm/shared-types";

// Story 15.1 — Edit dialog schema. Both fields are optional but at least
// one must be provided (refine, matching the BE Zod schema).
export const updateMemberSchema = z
  .object({
    name: z
      .string()
      .trim()
      .min(2, "At least 2 characters")
      .max(120, "At most 120 characters"),
    role: z.enum(["OWNER", "ADMIN", "MEMBER"]),
  });

export type UpdateMemberFormInput = z.infer<typeof updateMemberSchema>;
