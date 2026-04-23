import { Router } from "express";
import { validate } from "../../shared/middleware/validate.js";
import { asyncHandler } from "../../shared/middleware/asyncHandler.js";
import { requireTenant } from "../../shared/middleware/tenantContext.js";
import { requireRole } from "../../shared/middleware/requireRole.js";
import { uuidIdParamSchema } from "../../shared/schemas/uuidParam.js";
import {
  invoiceCreateSchema,
  invoiceListQuerySchema,
  invoiceUpdateSchema,
} from "./schema.js";
import * as controller from "./controller.js";

export const invoicesRouter = Router();

invoicesRouter.get(
  "/",
  ...requireTenant,
  validate(invoiceListQuerySchema, "query"),
  asyncHandler(controller.list),
);

invoicesRouter.post(
  "/",
  ...requireTenant,
  validate(invoiceCreateSchema, "body"),
  asyncHandler(controller.create),
);

invoicesRouter.get(
  "/:id",
  ...requireTenant,
  validate(uuidIdParamSchema, "params"),
  asyncHandler(controller.getOne),
);

invoicesRouter.patch(
  "/:id",
  ...requireTenant,
  validate(uuidIdParamSchema, "params"),
  validate(invoiceUpdateSchema, "body"),
  asyncHandler(controller.update),
);

invoicesRouter.delete(
  "/:id",
  ...requireTenant,
  requireRole("ADMIN"),
  validate(uuidIdParamSchema, "params"),
  asyncHandler(controller.remove),
);

invoicesRouter.get(
  "/:id/pdf",
  ...requireTenant,
  validate(uuidIdParamSchema, "params"),
  asyncHandler(controller.pdf),
);

invoicesRouter.post(
  "/:id/send",
  ...requireTenant,
  validate(uuidIdParamSchema, "params"),
  asyncHandler(controller.send),
);

invoicesRouter.post(
  "/:id/cancel",
  ...requireTenant,
  requireRole("ADMIN"),
  validate(uuidIdParamSchema, "params"),
  asyncHandler(controller.cancel),
);

// Story 8.4 — manually-triggered reminder. Open to any authenticated user
// (matches POST /invoices/:id/payments policy — sales reps own the chase).
invoicesRouter.post(
  "/:id/payment-reminder",
  ...requireTenant,
  validate(uuidIdParamSchema, "params"),
  asyncHandler(controller.paymentReminder),
);
