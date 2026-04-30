import { Router } from "express";
import { validate } from "../../shared/middleware/validate.js";
import { asyncHandler } from "../../shared/middleware/asyncHandler.js";
import { requireTenant } from "../../shared/middleware/tenantContext.js";
import { salesKpisQuerySchema } from "./schema.js";
import * as controller from "./controller.js";

export const analyticsRouter = Router();

analyticsRouter.use(...requireTenant);

analyticsRouter.get(
  "/sales-kpis",
  validate(salesKpisQuerySchema, "query"),
  asyncHandler(controller.getSalesKpis),
);
