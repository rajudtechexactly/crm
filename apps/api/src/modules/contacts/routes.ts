import { Router } from "express";
import { validate } from "../../shared/middleware/validate.js";
import { asyncHandler } from "../../shared/middleware/asyncHandler.js";
import { requireTenant } from "../../shared/middleware/tenantContext.js";
import { requireRole } from "../../shared/middleware/requireRole.js";
import { uuidIdParamSchema } from "../../shared/schemas/uuidParam.js";
import {
  contactCreateQuerySchema,
  contactCreateSchema,
  contactListQuerySchema,
  contactUpdateSchema,
} from "./schema.js";
import * as controller from "./controller.js";

export const contactsRouter = Router();

contactsRouter.get(
  "/",
  ...requireTenant,
  validate(contactListQuerySchema, "query"),
  asyncHandler(controller.list),
);

contactsRouter.post(
  "/",
  ...requireTenant,
  validate(contactCreateQuerySchema, "query"),
  validate(contactCreateSchema, "body"),
  asyncHandler(controller.create),
);

contactsRouter.get(
  "/:id",
  ...requireTenant,
  validate(uuidIdParamSchema, "params"),
  asyncHandler(controller.getOne),
);

contactsRouter.patch(
  "/:id",
  ...requireTenant,
  validate(uuidIdParamSchema, "params"),
  validate(contactUpdateSchema, "body"),
  asyncHandler(controller.update),
);

contactsRouter.delete(
  "/:id",
  ...requireTenant,
  requireRole("ADMIN"),
  validate(uuidIdParamSchema, "params"),
  asyncHandler(controller.remove),
);

// Story 10.2 — restore a soft-deleted contact. ADMIN+ only.
contactsRouter.post(
  "/:id/restore",
  ...requireTenant,
  requireRole("ADMIN"),
  validate(uuidIdParamSchema, "params"),
  asyncHandler(controller.restore),
);
