import { Router } from "express";
import { validate } from "../../shared/middleware/validate.js";
import { asyncHandler } from "../../shared/middleware/asyncHandler.js";
import { requireTenant } from "../../shared/middleware/tenantContext.js";
import { requireRole } from "../../shared/middleware/requireRole.js";
import { uuidIdParamSchema } from "../../shared/schemas/uuidParam.js";
import {
  leadAssignSchema,
  leadCreateSchema,
  leadListQuerySchema,
  leadUpdateSchema,
} from "./schema.js";
import * as controller from "./controller.js";
import { leadActivitiesRouter } from "./activities/routes.js";
import { leadImportRouter } from "./import/routes.js";

export const leadsRouter = Router();

// Bulk CSV import lives under /leads/import. Mount BEFORE the `/:id` routes
// so Express doesn't treat "import" as an :id.
leadsRouter.use("/import", leadImportRouter);

// Activity timeline lives under the lead — child router with mergeParams.
// `:leadId` is validated inside leadActivitiesRouter.
leadsRouter.use("/:leadId/activities", leadActivitiesRouter);

leadsRouter.get(
  "/",
  ...requireTenant,
  validate(leadListQuerySchema, "query"),
  asyncHandler(controller.list),
);

leadsRouter.post(
  "/",
  ...requireTenant,
  validate(leadCreateSchema, "body"),
  asyncHandler(controller.create),
);

leadsRouter.get(
  "/:id",
  ...requireTenant,
  validate(uuidIdParamSchema, "params"),
  asyncHandler(controller.getOne),
);

leadsRouter.patch(
  "/:id",
  ...requireTenant,
  validate(uuidIdParamSchema, "params"),
  validate(leadUpdateSchema, "body"),
  asyncHandler(controller.update),
);

leadsRouter.delete(
  "/:id",
  ...requireTenant,
  requireRole("ADMIN"),
  validate(uuidIdParamSchema, "params"),
  asyncHandler(controller.remove),
);

// Story 10.2 — restore a soft-deleted lead. ADMIN+ only (matches DELETE).
leadsRouter.post(
  "/:id/restore",
  ...requireTenant,
  requireRole("ADMIN"),
  validate(uuidIdParamSchema, "params"),
  asyncHandler(controller.restore),
);

leadsRouter.patch(
  "/:id/assign",
  ...requireTenant,
  requireRole("ADMIN"),
  validate(uuidIdParamSchema, "params"),
  validate(leadAssignSchema, "body"),
  asyncHandler(controller.assign),
);

leadsRouter.post(
  "/:id/convert",
  ...requireTenant,
  validate(uuidIdParamSchema, "params"),
  asyncHandler(controller.convert),
);
