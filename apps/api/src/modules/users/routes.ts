import { Router } from "express";
import { validate } from "../../shared/middleware/validate.js";
import { asyncHandler } from "../../shared/middleware/asyncHandler.js";
import { requireTenant } from "../../shared/middleware/tenantContext.js";
import { requireRole } from "../../shared/middleware/requireRole.js";
import * as controller from "./controller.js";
import { inviteSchema } from "./schema.js";

export const usersRouter = Router();

usersRouter.post(
  "/invite",
  ...requireTenant,
  requireRole("ADMIN"),
  validate(inviteSchema, "body"),
  asyncHandler(controller.invite),
);
