import { Router } from "express";
import { validate } from "../../../shared/middleware/validate.js";
import { asyncHandler } from "../../../shared/middleware/asyncHandler.js";
import { requirePlatformAdmin } from "../../../shared/middleware/requirePlatformAdmin.js";
import { loginLimiter } from "../../../shared/middleware/rateLimits.js";
import * as controller from "./controller.js";
import { adminLoginSchema } from "./schema.js";

export const platformAuthRouter = Router();

platformAuthRouter.post(
  "/login",
  loginLimiter,
  validate(adminLoginSchema, "body"),
  asyncHandler(controller.login),
);
platformAuthRouter.get(
  "/me",
  asyncHandler(requirePlatformAdmin),
  asyncHandler(controller.me),
);
