-- AlterTable: add converted_contact_id to leads (nullable, unique 1:1)
ALTER TABLE "leads" ADD COLUMN "converted_contact_id" UUID;

-- CreateTable: contacts
CREATE TABLE "contacts" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "tenant_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "email" TEXT,
    "phone" TEXT,
    "company" TEXT,
    "lead_id" UUID,
    "created_by_user_id" UUID NOT NULL,
    "notes" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "contacts_pkey" PRIMARY KEY ("id")
);

-- Indexes (mirror @@index in schema.prisma)
CREATE INDEX "contacts_tenant_id_name_idx" ON "contacts"("tenant_id", "name");
CREATE INDEX "contacts_tenant_id_email_idx" ON "contacts"("tenant_id", "email");
CREATE INDEX "contacts_tenant_id_lead_id_idx" ON "contacts"("tenant_id", "lead_id");

-- Unique 1:1 lead → contact link
CREATE UNIQUE INDEX "leads_converted_contact_id_key" ON "leads"("converted_contact_id");

-- FKs
ALTER TABLE "contacts" ADD CONSTRAINT "contacts_tenant_id_fkey"
    FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "contacts" ADD CONSTRAINT "contacts_created_by_user_id_fkey"
    FOREIGN KEY ("created_by_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "leads" ADD CONSTRAINT "leads_converted_contact_id_fkey"
    FOREIGN KEY ("converted_contact_id") REFERENCES "contacts"("id") ON DELETE SET NULL ON UPDATE CASCADE;
