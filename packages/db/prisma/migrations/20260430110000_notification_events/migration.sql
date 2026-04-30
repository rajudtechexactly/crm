-- Story 13.1+13.2 — schema bumps for the notification consumer migration.

ALTER TABLE "users"
  ADD COLUMN "phone_number" VARCHAR(40);

ALTER TABLE "notifications"
  ADD COLUMN "event_id" UUID;

-- Partial unique index — only enforces uniqueness for rows whose eventId is
-- populated. Legacy / sync-produced rows (event_id IS NULL) stay valid.
CREATE UNIQUE INDEX "notifications_event_id_user_id_partial_uq"
  ON "notifications" ("event_id", "user_id")
  WHERE "event_id" IS NOT NULL;

ALTER TABLE "event_outbox"
  ADD COLUMN "dedupe_key" TEXT;

CREATE UNIQUE INDEX "event_outbox_dedupe_key_key"
  ON "event_outbox" ("dedupe_key");
