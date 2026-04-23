-- CreateEnum
CREATE TYPE "TaxType" AS ENUM ('INTRA_STATE', 'INTER_STATE');

-- AlterTable: invoices — add GST breakdown snapshot.
-- Defaults are safe for any existing dev rows: taxType defaults INTRA_STATE,
-- tenantStateCode defaults to '' (loud-but-non-breaking sentinel — code paths
-- created post-migration always set the real value).
ALTER TABLE "invoices"
  ADD COLUMN "tax_type" "TaxType" NOT NULL DEFAULT 'INTRA_STATE',
  ADD COLUMN "tenant_state_code" CHAR(2) NOT NULL DEFAULT '',
  ADD COLUMN "customer_state_code" CHAR(2),
  ADD COLUMN "cgst_cents" BIGINT NOT NULL DEFAULT 0,
  ADD COLUMN "sgst_cents" BIGINT NOT NULL DEFAULT 0,
  ADD COLUMN "igst_cents" BIGINT NOT NULL DEFAULT 0;

-- AlterTable: invoice_line_items — per-line GST split.
ALTER TABLE "invoice_line_items"
  ADD COLUMN "line_cgst_cents" BIGINT NOT NULL DEFAULT 0,
  ADD COLUMN "line_sgst_cents" BIGINT NOT NULL DEFAULT 0,
  ADD COLUMN "line_igst_cents" BIGINT NOT NULL DEFAULT 0;
