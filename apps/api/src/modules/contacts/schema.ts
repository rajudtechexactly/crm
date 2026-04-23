import { z } from "zod";

export {
  contactCreateSchema,
  contactUpdateSchema,
  contactListQuerySchema,
  type ContactCreateInput,
  type ContactUpdateInput,
  type ContactListQuery,
  type Contact,
  type DuplicateContactMeta,
} from "@crm/shared-types";

/** `?force=true` bypasses the soft duplicate-email guard. */
export const contactCreateQuerySchema = z.object({
  force: z
    .union([z.string(), z.boolean()])
    .optional()
    .transform((v) => {
      if (typeof v === "boolean") return v;
      if (typeof v === "string") return v.toLowerCase() === "true" || v === "1";
      return false;
    }),
});
