import { Router } from "express";
import { validate } from "../../shared/middleware/validate.js";
import { asyncHandler } from "../../shared/middleware/asyncHandler.js";
import { requireTenant } from "../../shared/middleware/tenantContext.js";
import { requireRole } from "../../shared/middleware/requireRole.js";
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

invoicesRouter.get("/:id", ...requireTenant, asyncHandler(controller.getOne));

invoicesRouter.patch(
  "/:id",
  ...requireTenant,
  validate(invoiceUpdateSchema, "body"),
  asyncHandler(controller.update),
);

invoicesRouter.delete(
  "/:id",
  ...requireTenant,
  requireRole("ADMIN"),
  asyncHandler(controller.remove),
);

invoicesRouter.get("/:id/pdf", ...requireTenant, asyncHandler(controller.pdf));

invoicesRouter.post("/:id/send", ...requireTenant, asyncHandler(controller.send));

invoicesRouter.post(
  "/:id/cancel",
  ...requireTenant,
  requireRole("ADMIN"),
  asyncHandler(controller.cancel),
);
