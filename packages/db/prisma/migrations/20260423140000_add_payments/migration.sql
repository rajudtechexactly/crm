-- Story 8.1+8.2 — Payment recording (Manual + Stripe).

CREATE TYPE "PaymentMethod" AS ENUM ('CASH', 'CHEQUE', 'UPI', 'BANK_TRANSFER', 'STRIPE');
CREATE TYPE "PaymentStatus" AS ENUM ('SUCCEEDED', 'REFUNDED');

-- Denormalised running total — bumped atomically inside recordPayment.
ALTER TABLE "invoices"
  ADD COLUMN "paid_cents" BIGINT NOT NULL DEFAULT 0;

CREATE TABLE "payments" (
    "id"                   UUID NOT NULL,
    "tenant_id"            UUID NOT NULL,
    "invoice_id"           UUID NOT NULL,
    "amount_cents"         BIGINT NOT NULL,
    "currency"             TEXT NOT NULL DEFAULT 'INR',
    "method"               "PaymentMethod" NOT NULL,
    "status"               "PaymentStatus" NOT NULL DEFAULT 'SUCCEEDED',
    "external_provider"    TEXT,
    "external_id"          TEXT,
    "reference"            TEXT,
    "note"                 TEXT,
    "paid_at"              TIMESTAMPTZ(6) NOT NULL,
    "recorded_by_user_id"  UUID,
    "created_at"           TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at"           TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "payments_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "payments_tenant_id_invoice_id_paid_at_idx"
  ON "payments"("tenant_id", "invoice_id", "paid_at" DESC);

-- Webhook idempotency at the DB level. Stripe retries the same event on any
-- non-2xx including transient timeouts; this index turns ON CONFLICT DO
-- NOTHING into a race-free no-op.
CREATE UNIQUE INDEX "payments_external_provider_external_id_unique"
  ON "payments"("external_provider", "external_id")
  WHERE "external_id" IS NOT NULL;

ALTER TABLE "payments"
  ADD CONSTRAINT "payments_tenant_id_fkey"
  FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id")
  ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "payments"
  ADD CONSTRAINT "payments_invoice_id_fkey"
  FOREIGN KEY ("invoice_id") REFERENCES "invoices"("id")
  ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "payments"
  ADD CONSTRAINT "payments_recorded_by_user_id_fkey"
  FOREIGN KEY ("recorded_by_user_id") REFERENCES "users"("id")
  ON DELETE SET NULL ON UPDATE CASCADE;
