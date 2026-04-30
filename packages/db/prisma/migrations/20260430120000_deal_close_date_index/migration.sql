-- Story 14.1 — index for the won/lost-by-actual-close-date aggregate on
-- the analytics dashboard. tenantId is leftmost so the auto-injected
-- tenant filter from Prisma's $extends takes the index path.

CREATE INDEX "deals_tenant_status_actual_close_idx"
  ON "deals" ("tenant_id", "status", "actual_close_date");
