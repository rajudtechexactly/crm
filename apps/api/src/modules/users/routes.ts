import { Router } from "express";
import { validate } from "../../shared/middleware/validate.js";
import { asyncHandler } from "../../shared/middleware/asyncHandler.js";
import { requireAuth } from "../../shared/middleware/requireAuth.js";
import { requireRole } from "../../shared/middleware/requireRole.js";
import * as controller from "./controller.js";
import { inviteSchema } from "./schema.js";

export const usersRouter = Router();

usersRouter.post(
  "/invite",
  requireAuth,
  requireRole("ADMIN"),
  validate(inviteSchema, "body"),
  asyncHandler(controller.invite),
);
