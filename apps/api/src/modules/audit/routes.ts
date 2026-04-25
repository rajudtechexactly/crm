import { Router } from "express";
import { validate } from "../../shared/middleware/validate.js";
import { asyncHandler } from "../../shared/middleware/asyncHandler.js";
import { requireTenant } from "../../shared/middleware/tenantContext.js";
import { requireRole } from "../../shared/middleware/requireRole.js";
import { auditListQuerySchema } from "./schema.js";
import * as controller from "./controller.js";

export const auditRouter = Router();

// Story 10.1 — audit log is sensitive (shows everyone's activity, including
// OWNER actions). MEMBER and below get 403.

auditRouter.get(
  "/users",
  ...requireTenant,
  requireRole("ADMIN"),
  asyncHandler(controller.actors),
);

auditRouter.get(
  "/",
  ...requireTenant,
  requireRole("ADMIN"),
  validate(auditListQuerySchema, "query"),
  asyncHandler(controller.list),
);
