import { z } from "zod";

// Official 15-char GSTIN format:
//   2-digit state code + 10-char PAN (5 letters, 4 digits, 1 letter)
//   + 1 entity char (1-9 or A-Z) + 'Z' + 1 checksum char.
export const gstinRegex =
  /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$/;

export const tenantUpdateSchema = z.object({
  name: z
    .string()
    .trim()
    .min(3, "At least 3 characters")
    .max(80, "At most 80 characters"),
  gstin: z
    .string()
    .transform((v) => v.trim().toUpperCase())
    .refine((v) => v === "" || gstinRegex.test(v), {
      message:
        "GSTIN must be 15 characters in the official format (e.g., 27ABCDE1234F1Z5)",
    })
    .optional(),
  address: z
    .string()
    .trim()
    .max(500, "At most 500 characters")
    .optional(),
});

export type TenantUpdateInput = z.infer<typeof tenantUpdateSchema>;

export type TenantSettings = {
  id: string;
  name: string;
  gstin: string | null;
  address: string | null;
  logoUrl: string | null;
};
