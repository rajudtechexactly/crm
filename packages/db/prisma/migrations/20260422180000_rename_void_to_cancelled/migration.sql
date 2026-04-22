-- Story 4.5 — align with Jira spec: VOID → CANCELLED.
-- ALTER TYPE ... RENAME VALUE is supported in Postgres 10+. Atomic, no row
-- rewrites needed; existing 'VOID' rows become 'CANCELLED' in place.
ALTER TYPE "InvoiceStatus" RENAME VALUE 'VOID' TO 'CANCELLED';
