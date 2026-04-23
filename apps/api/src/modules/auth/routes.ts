import { Router } from "express";
import { validate } from "../../shared/middleware/validate.js";
import { asyncHandler } from "../../shared/middleware/asyncHandler.js";
import {
  loginLimiter,
  signupLimiter,
} from "../../shared/middleware/rateLimits.js";
import * as controller from "./controller.js";
import {
  signupSchema,
  verifyQuerySchema,
  loginSchema,
  forgotPasswordSchema,
  resetPasswordSchema,
  acceptInviteSchema,
  inviteInfoQuerySchema,
} from "./schema.js";
import { requireAuth } from "../../shared/middleware/requireAuth.js";

export const authRouter = Router();

authRouter.post(
  "/signup",
  signupLimiter,
  validate(signupSchema, "body"),
  asyncHandler(controller.signup),
);
authRouter.get(
  "/verify",
  validate(verifyQuerySchema, "query"),
  asyncHandler(controller.verify),
);
authRouter.post(
  "/login",
  loginLimiter,
  validate(loginSchema, "body"),
  asyncHandler(controller.login),
);
authRouter.post(
  "/forgot-password",
  loginLimiter,
  validate(forgotPasswordSchema, "body"),
  asyncHandler(controller.forgotPassword),
);
authRouter.post(
  "/reset-password",
  signupLimiter,
  validate(resetPasswordSchema, "body"),
  asyncHandler(controller.resetPassword),
);
authRouter.get("/me", requireAuth, asyncHandler(controller.me));
authRouter.get(
  "/invite-info",
  validate(inviteInfoQuerySchema, "query"),
  asyncHandler(controller.inviteInfo),
);
authRouter.post(
  "/accept-invite",
  signupLimiter,
  validate(acceptInviteSchema, "body"),
  asyncHandler(controller.acceptInvite),
);
