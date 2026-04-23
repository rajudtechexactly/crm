import { Router } from "express";
import rateLimit from "express-rate-limit";
import { validate } from "../../../shared/middleware/validate.js";
import { asyncHandler } from "../../../shared/middleware/asyncHandler.js";
import { requirePlatformAdmin } from "../../../shared/middleware/requirePlatformAdmin.js";
import { isTest } from "../../../shared/config.js";
import * as controller from "./controller.js";
import { adminLoginSchema } from "./schema.js";

export const platformAuthRouter = Router();

const adminAuthLimiter = rateLimit({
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

platformAuthRouter.post(
  "/login",
  adminAuthLimiter,
  validate(adminLoginSchema, "body"),
  asyncHandler(controller.login),
);
platformAuthRouter.get(
  "/me",
  asyncHandler(requirePlatformAdmin),
  asyncHandler(controller.me),
);
