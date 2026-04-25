import { Router } from "express";
import { validate } from "../../shared/middleware/validate.js";
import { asyncHandler } from "../../shared/middleware/asyncHandler.js";
import { requireTenant } from "../../shared/middleware/tenantContext.js";
import {
  eventTypeParamSchema,
  updatePreferenceBodySchema,
} from "./schema.js";
import * as controller from "./controller.js";

export const notificationPreferencesRouter = Router();

notificationPreferencesRouter.get(
  "/",
  ...requireTenant,
  asyncHandler(controller.get),
);

notificationPreferencesRouter.patch(
  "/:eventType",
  ...requireTenant,
  validate(eventTypeParamSchema, "params"),
  validate(updatePreferenceBodySchema, "body"),
  asyncHandler(controller.update),
);
