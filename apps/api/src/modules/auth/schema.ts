import { z } from "zod";
import { signupSchema, verifyTokenSchema, loginSchema } from "@crm/shared-types";

export { signupSchema, verifyTokenSchema, loginSchema };

export const verifyQuerySchema = z.object({
  token: z.string().min(10),
});
