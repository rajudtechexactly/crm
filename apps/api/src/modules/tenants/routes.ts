import { Router } from "express";
import { validate } from "../../shared/middleware/validate.js";
import { asyncHandler } from "../../shared/middleware/asyncHandler.js";
import { requireTenant } from "../../shared/middleware/tenantContext.js";
import { requireRole } from "../../shared/middleware/requireRole.js";
import { tenantUpdateSchema } from "./schema.js";
import * as controller from "./controller.js";

export const tenantsRouter = Router();

// Read is open to any authed user — invoice header / email footer needs the
// logo and name regardless of role.
tenantsRouter.get("/", ...requireTenant, asyncHandler(controller.get));

// Mutations are OWNER-only.
tenantsRouter.patch(
  "/",
  ...requireTenant,
  requireRole("OWNER"),
  validate(tenantUpdateSchema, "body"),
  asyncHandler(controller.update),
);

tenantsRouter.post(
  "/logo",
  ...requireTenant,
  requireRole("OWNER"),
  controller.uploadLogo,
);

tenantsRouter.delete(
  "/logo",
  ...requireTenant,
  requireRole("OWNER"),
  asyncHandler(controller.deleteLogo),
);
