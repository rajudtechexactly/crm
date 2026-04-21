import { z } from "zod";
import {
  signupSchema,
  verifyTokenSchema,
  loginSchema,
  forgotPasswordSchema,
  resetPasswordSchema,
} from "@crm/shared-types";

export {
  signupSchema,
  verifyTokenSchema,
  loginSchema,
  forgotPasswordSchema,
  resetPasswordSchema,
};

export const verifyQuerySchema = z.object({
  token: z.string().min(10),
});
