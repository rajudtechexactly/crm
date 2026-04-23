import { Router } from "express";
import { validate } from "../../../shared/middleware/validate.js";
import { asyncHandler } from "../../../shared/middleware/asyncHandler.js";
import { requirePlatformAdmin } from "../../../shared/middleware/requirePlatformAdmin.js";
import { uuidIdParamSchema } from "../../../shared/schemas/uuidParam.js";
import * as controller from "./controller.js";
import { tenantListQuerySchema } from "./schema.js";

export const platformTenantsRouter = Router();

// All endpoints in this router require a platform admin token. Mounted at
// /api/admin/tenants in app.ts; cross-tenant by design.
platformTenantsRouter.use(asyncHandler(requirePlatformAdmin));

platformTenantsRouter.get(
  "/",
  validate(tenantListQuerySchema, "query"),
  asyncHandler(controller.list),
);
platformTenantsRouter.get(
  "/:id",
  validate(uuidIdParamSchema, "params"),
  asyncHandler(controller.detail),
);
platformTenantsRouter.post(
  "/:id/suspend",
  validate(uuidIdParamSchema, "params"),
  asyncHandler(controller.suspend),
);
platformTenantsRouter.post(
  "/:id/reactivate",
  validate(uuidIdParamSchema, "params"),
  asyncHandler(controller.reactivate),
);
