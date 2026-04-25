import { Router } from "express";
import { validate } from "../../shared/middleware/validate.js";
import { asyncHandler } from "../../shared/middleware/asyncHandler.js";
import { requireTenant } from "../../shared/middleware/tenantContext.js";
import { requireRole } from "../../shared/middleware/requireRole.js";
import { uuidIdParamSchema } from "../../shared/schemas/uuidParam.js";
import {
  dealCreateSchema,
  dealListQuerySchema,
  dealUpdateSchema,
} from "@crm/shared-types";
import * as controller from "./controller.js";

export const dealsRouter = Router();

dealsRouter.get(
  "/",
  ...requireTenant,
  validate(dealListQuerySchema, "query"),
  asyncHandler(controller.list),
);

dealsRouter.post(
  "/",
  ...requireTenant,
  validate(dealCreateSchema, "body"),
  asyncHandler(controller.create),
);

dealsRouter.get(
  "/:id",
  ...requireTenant,
  validate(uuidIdParamSchema, "params"),
  asyncHandler(controller.getOne),
);

dealsRouter.patch(
  "/:id",
  ...requireTenant,
  validate(uuidIdParamSchema, "params"),
  validate(dealUpdateSchema, "body"),
  asyncHandler(controller.update),
);

dealsRouter.delete(
  "/:id",
  ...requireTenant,
  requireRole("ADMIN"),
  validate(uuidIdParamSchema, "params"),
  asyncHandler(controller.remove),
);

// Story 10.2 — restore a soft-deleted deal. ADMIN+ only.
dealsRouter.post(
  "/:id/restore",
  ...requireTenant,
  requireRole("ADMIN"),
  validate(uuidIdParamSchema, "params"),
  asyncHandler(controller.restore),
);

// Story 7.4 — open to any authenticated user (matches POST /invoices policy).
dealsRouter.post(
  "/:id/convert-to-invoice",
  ...requireTenant,
  validate(uuidIdParamSchema, "params"),
  asyncHandler(controller.convertToInvoice),
);

// Stages (read-only in this PR; create/reorder land in Story 7.2+).
export const dealStagesRouter = Router();
dealStagesRouter.get("/", ...requireTenant, asyncHandler(controller.listStages));
