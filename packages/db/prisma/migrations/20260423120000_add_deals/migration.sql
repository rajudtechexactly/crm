-- Story 7.1+7.3 — Deals pipeline + stage history + win probability.

CREATE TYPE "DealStatus" AS ENUM ('OPEN', 'WON', 'LOST');

CREATE TABLE "deal_stages" (
    "id"          UUID NOT NULL,
    "tenant_id"   UUID NOT NULL,
    "name"        TEXT NOT NULL,
    "position"    INTEGER NOT NULL,
    "probability" INTEGER NOT NULL,
    "is_won"      BOOLEAN NOT NULL DEFAULT false,
    "is_lost"     BOOLEAN NOT NULL DEFAULT false,
    "is_active"   BOOLEAN NOT NULL DEFAULT true,
    "created_at"  TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at"  TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "deal_stages_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "deal_stages_tenant_id_position_key"
  ON "deal_stages"("tenant_id", "position");
CREATE INDEX "deal_stages_tenant_id_is_active_idx"
  ON "deal_stages"("tenant_id", "is_active");

ALTER TABLE "deal_stages"
  ADD CONSTRAINT "deal_stages_tenant_id_fkey"
  FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id")
  ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "deals" (
    "id"                   UUID NOT NULL,
    "tenant_id"            UUID NOT NULL,
    "title"                TEXT NOT NULL,
    "value_cents"          BIGINT NOT NULL,
    "currency"             TEXT NOT NULL DEFAULT 'INR',
    "stage_id"             UUID NOT NULL,
    "contact_id"           UUID NOT NULL,
    "lead_id"              UUID,
    "owner_user_id"        UUID NOT NULL,
    "expected_close_date"  DATE,
    "actual_close_date"    DATE,
    "status"               "DealStatus" NOT NULL DEFAULT 'OPEN',
    "created_by_user_id"   UUID NOT NULL,
    "created_at"           TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at"           TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "deals_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "deals_tenant_id_status_stage_id_idx"
  ON "deals"("tenant_id", "status", "stage_id");
CREATE INDEX "deals_tenant_id_contact_id_idx"
  ON "deals"("tenant_id", "contact_id");
CREATE INDEX "deals_tenant_id_owner_user_id_idx"
  ON "deals"("tenant_id", "owner_user_id");

ALTER TABLE "deals"
  ADD CONSTRAINT "deals_tenant_id_fkey"
  FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id")
  ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "deals"
  ADD CONSTRAINT "deals_stage_id_fkey"
  FOREIGN KEY ("stage_id") REFERENCES "deal_stages"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "deals"
  ADD CONSTRAINT "deals_contact_id_fkey"
  FOREIGN KEY ("contact_id") REFERENCES "contacts"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "deals"
  ADD CONSTRAINT "deals_lead_id_fkey"
  FOREIGN KEY ("lead_id") REFERENCES "leads"("id")
  ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "deals"
  ADD CONSTRAINT "deals_owner_user_id_fkey"
  FOREIGN KEY ("owner_user_id") REFERENCES "users"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "deals"
  ADD CONSTRAINT "deals_created_by_user_id_fkey"
  FOREIGN KEY ("created_by_user_id") REFERENCES "users"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "deal_stage_history" (
    "id"                 UUID NOT NULL,
    "tenant_id"          UUID NOT NULL,
    "deal_id"            UUID NOT NULL,
    "from_stage_id"      UUID,
    "to_stage_id"        UUID NOT NULL,
    "moved_by_user_id"   UUID NOT NULL,
    "note"               TEXT,
    "created_at"         TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "deal_stage_history_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "deal_stage_history_tenant_id_deal_id_created_at_idx"
  ON "deal_stage_history"("tenant_id", "deal_id", "created_at" DESC);

ALTER TABLE "deal_stage_history"
  ADD CONSTRAINT "deal_stage_history_tenant_id_fkey"
  FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id")
  ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "deal_stage_history"
  ADD CONSTRAINT "deal_stage_history_deal_id_fkey"
  FOREIGN KEY ("deal_id") REFERENCES "deals"("id")
  ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "deal_stage_history"
  ADD CONSTRAINT "deal_stage_history_from_stage_id_fkey"
  FOREIGN KEY ("from_stage_id") REFERENCES "deal_stages"("id")
  ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "deal_stage_history"
  ADD CONSTRAINT "deal_stage_history_to_stage_id_fkey"
  FOREIGN KEY ("to_stage_id") REFERENCES "deal_stages"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "deal_stage_history"
  ADD CONSTRAINT "deal_stage_history_moved_by_user_id_fkey"
  FOREIGN KEY ("moved_by_user_id") REFERENCES "users"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

-- Backfill default 6-stage pipeline for every existing tenant.
-- New tenants get the same set via tenants/repo.ts::seedDefaultDealStages.
INSERT INTO "deal_stages" ("id", "tenant_id", "name", "position", "probability", "is_won", "is_lost", "is_active", "created_at", "updated_at")
SELECT gen_random_uuid(), t.id, s.name, s.position, s.probability, s.is_won, s.is_lost, true, now(), now()
FROM "tenants" t
CROSS JOIN (VALUES
  ('Lead In',     1,  10, false, false),
  ('Qualified',   2,  25, false, false),
  ('Proposal',    3,  50, false, false),
  ('Negotiation', 4,  70, false, false),
  ('Won',         5, 100, true,  false),
  ('Lost',        6,   0, false, true)
) AS s(name, position, probability, is_won, is_lost);
