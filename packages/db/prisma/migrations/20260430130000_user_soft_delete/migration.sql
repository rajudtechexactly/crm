-- Story 15.1 — soft-delete on users. Hard-delete would corrupt attribution
-- on the deals/invoices/audit/payments/messages that reference user.id.

ALTER TABLE "users"
  ADD COLUMN "deleted_at" TIMESTAMPTZ(6),
  ADD COLUMN "deleted_by_user_id" UUID;

ALTER TABLE "users"
  ADD CONSTRAINT "users_deleted_by_user_id_fkey"
    FOREIGN KEY ("deleted_by_user_id") REFERENCES "users"("id")
    ON DELETE SET NULL ON UPDATE CASCADE;

-- Replace the rigid unique with a partial unique. Re-inviting a soft-
-- deleted email is then a non-conflict; the invite-accept path can revive
-- the original row instead of creating a duplicate.
DROP INDEX "users_tenant_id_email_key";

CREATE UNIQUE INDEX "users_tenant_email_active_uq"
  ON "users" ("tenant_id", "email")
  WHERE "deleted_at" IS NULL;

CREATE INDEX "users_tenant_id_deleted_at_idx"
  ON "users" ("tenant_id", "deleted_at");
