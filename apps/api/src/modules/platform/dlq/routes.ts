import { Router } from "express";
import { asyncHandler } from "../../../shared/middleware/asyncHandler.js";
import { requirePlatformAdmin } from "../../../shared/middleware/requirePlatformAdmin.js";
import * as controller from "./controller.js";

export const platformDlqRouter = Router();

// Cross-tenant infra — DLQ messages span tenants. Per-tenant ADMIN must NOT
// see other tenants' payloads; platform admin is the right gate.
platformDlqRouter.use(asyncHandler(requirePlatformAdmin));

platformDlqRouter.get("/", asyncHandler(controller.list));
