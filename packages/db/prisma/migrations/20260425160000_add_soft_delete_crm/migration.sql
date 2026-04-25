-- Story 10.2 — soft delete for Lead, Contact, Deal. Two columns per entity
-- (`deleted_at` + `deleted_by_user_id`) plus a partial index on the predicate
-- column for fast trash queries. The `lead_activities` table already had its
-- own soft-delete from an earlier story; not touched.

-- LEADS ----------------------------------------------------------------------
ALTER TABLE "leads"
    ADD COLUMN "deleted_at" TIMESTAMPTZ(6),
    ADD COLUMN "deleted_by_user_id" UUID;

CREATE INDEX "leads_tenant_id_deleted_at_idx" ON "leads"("tenant_id", "deleted_at");

ALTER TABLE "leads" ADD CONSTRAINT "leads_deleted_by_user_id_fkey"
    FOREIGN KEY ("deleted_by_user_id") REFERENCES "users"("id")
    ON DELETE SET NULL ON UPDATE CASCADE;

-- CONTACTS -------------------------------------------------------------------
ALTER TABLE "contacts"
    ADD COLUMN "deleted_at" TIMESTAMPTZ(6),
    ADD COLUMN "deleted_by_user_id" UUID;

CREATE INDEX "contacts_tenant_id_deleted_at_idx" ON "contacts"("tenant_id", "deleted_at");

ALTER TABLE "contacts" ADD CONSTRAINT "contacts_deleted_by_user_id_fkey"
    FOREIGN KEY ("deleted_by_user_id") REFERENCES "users"("id")
    ON DELETE SET NULL ON UPDATE CASCADE;

-- DEALS ----------------------------------------------------------------------
ALTER TABLE "deals"
    ADD COLUMN "deleted_at" TIMESTAMPTZ(6),
    ADD COLUMN "deleted_by_user_id" UUID;

CREATE INDEX "deals_tenant_id_deleted_at_idx" ON "deals"("tenant_id", "deleted_at");

ALTER TABLE "deals" ADD CONSTRAINT "deals_deleted_by_user_id_fkey"
    FOREIGN KEY ("deleted_by_user_id") REFERENCES "users"("id")
    ON DELETE SET NULL ON UPDATE CASCADE;
