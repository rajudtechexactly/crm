import { Router } from "express";
import { requireTenant } from "../../../shared/middleware/tenantContext.js";
import * as controller from "./controller.js";

export const leadImportRouter = Router();

// Any authed user can bulk-import — same gate as POST /leads.
leadImportRouter.post("/", ...requireTenant, controller.importLeads);
