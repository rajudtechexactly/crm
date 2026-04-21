import { z } from "zod";
import {
  signupSchema,
  verifyTokenSchema,
  loginSchema,
  forgotPasswordSchema,
  resetPasswordSchema,
  acceptInviteSchema,
} from "@crm/shared-types";

export {
  signupSchema,
  verifyTokenSchema,
  loginSchema,
  forgotPasswordSchema,
  resetPasswordSchema,
  acceptInviteSchema,
};

export const verifyQuerySchema = z.object({
  token: z.string().min(10),
});

export const inviteInfoQuerySchema = z.object({
  token: z.string().min(10),
});
