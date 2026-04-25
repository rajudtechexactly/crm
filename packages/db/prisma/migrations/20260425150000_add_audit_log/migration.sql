-- Story 10.1 — generic who-did-what audit log. Covers invoices + payments
-- today; the ROLE_CHANGED action is in the enum for the day the role-edit
-- endpoint lands. The narrow invoice_audit_log table from Story 4.x is left
-- alone for back-compat.

-- CreateEnum
CREATE TYPE "AuditAction" AS ENUM ('UPDATED', 'SENT', 'CANCELLED', 'DELETED', 'RECORDED', 'ROLE_CHANGED');

-- CreateEnum
CREATE TYPE "AuditEntity" AS ENUM ('INVOICE', 'PAYMENT', 'USER');

-- CreateTable
CREATE TABLE "audit_log" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "actor_user_id" UUID,
    "actor_role" "Role",
    "action" "AuditAction" NOT NULL,
    "entity_type" "AuditEntity" NOT NULL,
    "entity_id" UUID NOT NULL,
    "diff" JSONB,
    "metadata" JSONB,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "audit_log_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "audit_log_tenant_id_created_at_idx" ON "audit_log"("tenant_id", "created_at" DESC);

-- CreateIndex
CREATE INDEX "audit_log_tenant_id_actor_user_id_created_at_idx" ON "audit_log"("tenant_id", "actor_user_id", "created_at" DESC);

-- CreateIndex
CREATE INDEX "audit_log_tenant_id_entity_type_entity_id_created_at_idx" ON "audit_log"("tenant_id", "entity_type", "entity_id", "created_at" DESC);

-- AddForeignKey
ALTER TABLE "audit_log" ADD CONSTRAINT "audit_log_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "audit_log" ADD CONSTRAINT "audit_log_actor_user_id_fkey" FOREIGN KEY ("actor_user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
