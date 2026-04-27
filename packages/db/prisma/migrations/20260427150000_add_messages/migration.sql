-- Story 12.1+12.2 — direct messages (DMs only this story; recipientId NOT NULL).
-- Tenant-scoped via the Prisma extension (added to TENANT_SCOPED_MODELS).
-- Three indexes cover recipient inbox, sender outbox, and unread-count badge.

-- CreateTable
CREATE TABLE "messages" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "sender_id" UUID NOT NULL,
    "recipient_id" UUID NOT NULL,
    "body" VARCHAR(4000) NOT NULL,
    "read_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "messages_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "messages_tenant_id_recipient_id_created_at_idx" ON "messages"("tenant_id", "recipient_id", "created_at");

-- CreateIndex
CREATE INDEX "messages_tenant_id_sender_id_created_at_idx" ON "messages"("tenant_id", "sender_id", "created_at");

-- CreateIndex
CREATE INDEX "messages_tenant_id_recipient_id_read_at_idx" ON "messages"("tenant_id", "recipient_id", "read_at");

-- AddForeignKey
ALTER TABLE "messages" ADD CONSTRAINT "messages_sender_id_fkey" FOREIGN KEY ("sender_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "messages" ADD CONSTRAINT "messages_recipient_id_fkey" FOREIGN KEY ("recipient_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
