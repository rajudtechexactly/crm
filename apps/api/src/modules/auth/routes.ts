import { Router } from "express";
import rateLimit from "express-rate-limit";
import { validate } from "../../shared/middleware/validate.js";
import { asyncHandler } from "../../shared/middleware/asyncHandler.js";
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
import { isTest } from "../../shared/config.js";
import { requireAuth } from "../../shared/middleware/requireAuth.js";

export const authRouter = Router();

const authLimiter = rateLimit({
  windowMs: 60_000,
  limit: isTest ? 10_000 : 10,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  skip: () => isTest,
  handler: (_req, res) => {
    res.status(429).json({
      success: false,
      error: {
        code: "RATE_LIMITED",
        message: "Too many requests. Try again in a minute.",
      },
    });
  },
});

authRouter.post(
  "/signup",
  authLimiter,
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
  authLimiter,
  validate(loginSchema, "body"),
  asyncHandler(controller.login),
);
authRouter.post(
  "/forgot-password",
  authLimiter,
  validate(forgotPasswordSchema, "body"),
  asyncHandler(controller.forgotPassword),
);
authRouter.post(
  "/reset-password",
  authLimiter,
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
  authLimiter,
  validate(acceptInviteSchema, "body"),
  asyncHandler(controller.acceptInvite),
);
