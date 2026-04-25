-- Story 9.3 — SMS transactional outbox. Mirrors email_outbox shape; separate
-- table because content shape differs (no attachments) and the worker code
-- paths are clearer kept apart. Provider routing (+91 → MSG91, else → Twilio
-- with warning log) lives in the transport, not the table.

-- CreateEnum
CREATE TYPE "SmsOutboxStatus" AS ENUM ('PENDING', 'SENT', 'FAILED');

-- CreateTable
CREATE TABLE "sms_outbox" (
    "id" UUID NOT NULL,
    "template" TEXT NOT NULL,
    "to_address" TEXT NOT NULL,
    "payload" JSONB NOT NULL,
    "status" "SmsOutboxStatus" NOT NULL DEFAULT 'PENDING',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "max_attempts" INTEGER NOT NULL DEFAULT 5,
    "last_error" TEXT,
    "next_attempt_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "sent_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "sms_outbox_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "sms_outbox_status_next_attempt_at_idx" ON "sms_outbox"("status", "next_attempt_at");
