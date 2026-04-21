import type { RequestHandler } from "express";
import { requireAuth } from "./requireAuth.js";
import { runInTenantContext } from "../tenantContext.js";

export const tenantContext: RequestHandler = (req, _res, next) => {
  const ctx = req.context;
  if (!ctx) return next();
  runInTenantContext(
    { tenantId: ctx.tenantId, userId: ctx.userId, role: ctx.role },
    () => next(),
  );
};

/**
 * Convenience composition — every tenant-scoped protected route should use this.
 * Example: router.post('/leads', ...requireTenant, validate(...), handler)
 */
export const requireTenant: RequestHandler[] = [requireAuth, tenantContext];
