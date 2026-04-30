import { Router } from "express";
import { validate } from "../../shared/middleware/validate.js";
import { asyncHandler } from "../../shared/middleware/asyncHandler.js";
import { requireTenant } from "../../shared/middleware/tenantContext.js";
import { requireRole } from "../../shared/middleware/requireRole.js";
import * as controller from "./controller.js";
import {
  inviteSchema,
  profileUpdateSchema,
  updateMemberSchema,
} from "./schema.js";

export const usersRouter = Router();

usersRouter.get("/", ...requireTenant, asyncHandler(controller.list));

usersRouter.patch(
  "/me",
  ...requireTenant,
  validate(profileUpdateSchema, "body"),
  asyncHandler(controller.updateMe),
);

usersRouter.post(
  "/invite",
  ...requireTenant,
  requireRole("ADMIN"),
  validate(inviteSchema, "body"),
  asyncHandler(controller.invite),
);

// Story 15.1 — admin edits / removes / restores another member.
usersRouter.patch(
  "/:id",
  ...requireTenant,
  requireRole("ADMIN"),
  validate(updateMemberSchema, "body"),
  asyncHandler(controller.updateMember),
);

usersRouter.delete(
  "/:id",
  ...requireTenant,
  requireRole("ADMIN"),
  asyncHandler(controller.softDeleteMember),
);

usersRouter.post(
  "/:id/restore",
  ...requireTenant,
  requireRole("ADMIN"),
  asyncHandler(controller.restoreMember),
);
