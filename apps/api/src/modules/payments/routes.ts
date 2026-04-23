import { Router } from "express";
import { validate } from "../../shared/middleware/validate.js";
import { asyncHandler } from "../../shared/middleware/asyncHandler.js";
import { requireTenant } from "../../shared/middleware/tenantContext.js";
import { uuidIdParamSchema } from "../../shared/schemas/uuidParam.js";
import { paymentRecordSchema } from "@crm/shared-types";
import * as controller from "./controller.js";

/// Mounted under `/invoices` in app.ts so URLs read naturally:
///   POST /invoices/:id/payments         — record manual payment
///   GET  /invoices/:id/payments         — list payments for invoice
///   POST /invoices/:id/payment-link     — generate Stripe checkout URL
export const invoicePaymentsRouter = Router({ mergeParams: true });

invoicePaymentsRouter.post(
  "/:id/payments",
  ...requireTenant,
  validate(uuidIdParamSchema, "params"),
  validate(paymentRecordSchema, "body"),
  asyncHandler(controller.record),
);

invoicePaymentsRouter.get(
  "/:id/payments",
  ...requireTenant,
  validate(uuidIdParamSchema, "params"),
  asyncHandler(controller.list),
);

invoicePaymentsRouter.post(
  "/:id/payment-link",
  ...requireTenant,
  validate(uuidIdParamSchema, "params"),
  asyncHandler(controller.paymentLink),
);

/// Story 8.3 — flat /payments/:id surface for per-payment endpoints (receipt
/// PDF today, refunds + email-receipt later). Mounted at /payments in app.ts.
export const paymentsRouter = Router();

paymentsRouter.get(
  "/:id/receipt",
  ...requireTenant,
  validate(uuidIdParamSchema, "params"),
  asyncHandler(controller.receipt),
);
