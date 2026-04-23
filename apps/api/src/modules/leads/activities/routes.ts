import { Router } from "express";
import { validate } from "../../../shared/middleware/validate.js";
import { asyncHandler } from "../../../shared/middleware/asyncHandler.js";
import { requireTenant } from "../../../shared/middleware/tenantContext.js";
import {
  uuidLeadActivityParamsSchema,
  uuidLeadIdParamSchema,
} from "../../../shared/schemas/uuidParam.js";
import {
  leadActivityCreateSchema,
  leadActivityListQuerySchema,
} from "./schema.js";
import * as controller from "./controller.js";

// `mergeParams` so we can read `:leadId` from the parent leads router.
export const leadActivitiesRouter = Router({ mergeParams: true });

leadActivitiesRouter.get(
  "/",
  ...requireTenant,
  validate(uuidLeadIdParamSchema, "params"),
  validate(leadActivityListQuerySchema, "query"),
  asyncHandler(controller.list),
);

leadActivitiesRouter.post(
  "/",
  ...requireTenant,
  validate(uuidLeadIdParamSchema, "params"),
  validate(leadActivityCreateSchema, "body"),
  asyncHandler(controller.create),
);

// Soft delete — author can delete their own; ADMIN+ can delete anyone's.
// The 403 / hard-delete distinction lives in the service.
leadActivitiesRouter.delete(
  "/:activityId",
  ...requireTenant,
  validate(uuidLeadActivityParamsSchema, "params"),
  asyncHandler(controller.softDelete),
);
