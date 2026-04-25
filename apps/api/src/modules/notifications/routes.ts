import { Router } from "express";
import { validate } from "../../shared/middleware/validate.js";
import { asyncHandler } from "../../shared/middleware/asyncHandler.js";
import { requireTenant } from "../../shared/middleware/tenantContext.js";
import { uuidIdParamSchema } from "../../shared/schemas/uuidParam.js";
import { notificationListQuerySchema } from "./schema.js";
import * as controller from "./controller.js";

export const notificationsRouter = Router();

notificationsRouter.get(
  "/",
  ...requireTenant,
  validate(notificationListQuerySchema, "query"),
  asyncHandler(controller.list),
);

notificationsRouter.get(
  "/unread-count",
  ...requireTenant,
  asyncHandler(controller.unreadCount),
);

notificationsRouter.post(
  "/read-all",
  ...requireTenant,
  asyncHandler(controller.markAllRead),
);

notificationsRouter.post(
  "/:id/read",
  ...requireTenant,
  validate(uuidIdParamSchema, "params"),
  asyncHandler(controller.markRead),
);
