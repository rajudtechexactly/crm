import { Router } from "express";
import { requireAuth } from "../../shared/middleware/requireAuth.js";
import { requireRole } from "../../shared/middleware/requireRole.js";
import { ok } from "../../shared/response.js";

export const adminRouter = Router();

adminRouter.get("/ping", requireAuth, requireRole("ADMIN"), (req, res) => {
  ok(res, {
    pong: true,
    as: {
      userId: req.context!.userId,
      tenantId: req.context!.tenantId,
      role: req.context!.role,
    },
  });
});
