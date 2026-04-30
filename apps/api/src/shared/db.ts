import { PrismaClient } from "@crm/db";
import { config } from "./config.js";
import { AppError } from "./errors.js";
import { getTenantContext } from "./tenantContext.js";
import { isIncludeDeleted } from "./softDelete.js";

/**
 * Models whose rows carry `tenant_id`. Every read, write, update, and delete on
 * these models is auto-filtered by the caller's tenant, via the Prisma extension
 * below. Add new tenant-scoped models to this set as they land (lead, contact,
 * deal, invoice, payment, activity, audit_log, ...).
 *
 * Rules:
 *   - `User` stays OFF this list — login must find a user by email cross-tenant.
 *     After auth, `req.context.tenantId` is the authority.
 *   - Tokens (`EmailVerificationToken`, `PasswordResetToken`) are tied to a user
 *     but their lookup happens pre-auth by a globally unique hash, so they stay
 *     off this list too.
 */
const TENANT_SCOPED_MODELS: ReadonlySet<string> = new Set([
  "Invite",
  "Lead",
  "Contact",
  "LeadActivity",
  "Invoice",
  "InvoiceLineItem",
  "InvoiceAuditLog",
  // DealStage is intentionally NOT scoped — it's seeded at signup time when
  // there's no tenant context yet (we're CREATING the tenant). Reads filter
  // on tenantId manually inside the deals service.
  "Deal",
  "DealStageHistory",
  "Payment",
  "Notification",
  "NotificationPreference",
  "AuditLog",
  // Story 12.1+12.2+12.3 — chat. Auto-filter ensures a tenant can't read or
  // write another tenant's conversations / members / messages even via a
  // buggy where clause.
  "Conversation",
  "Message",
  // ConversationMember intentionally NOT scoped — it has no `tenantId`
  // column (the membership row carries only conversationId + userId; the
  // tenant comes from the parent Conversation). Service code reads it
  // through Conversation joins which ARE scoped.
  // Story 12.7 — call history.
  "Call",
  // CallParticipant intentionally NOT scoped — same reasoning as
  // ConversationMember (tenant comes through the Call relation).
]);

// Story 10.2 — models with `deletedAt` soft-delete columns. The extension
// auto-appends `deletedAt: null` to every WHERE_OPS query unless the request
// is wrapped in `runIncludeDeleted` (used by the trash-view endpoints).
const SOFT_DELETABLE_MODELS: ReadonlySet<string> = new Set([
  "Lead",
  "Contact",
  "Deal",
  // Story 15.1 — soft-delete on users. Auto-filter excludes removed
  // members from every list query; restore + admin "Removed" tab use
  // `runIncludeDeleted` to opt back in.
  "User",
]);

const WHERE_OPS = new Set([
  "findFirst",
  "findFirstOrThrow",
  "findMany",
  "update",
  "updateMany",
  "delete",
  "deleteMany",
  "count",
  "aggregate",
  "groupBy",
]);

// `findUnique` / `findUniqueOrThrow` on a scoped model is forbidden because
// Prisma requires the where clause to match a unique index exactly — adding
// `tenantId` to it would break the index match. Use `findFirst` instead, or
// reach for `rawPrisma()` in shared/db-escape.ts for cross-tenant lookups by
// globally unique tokens (accept-invite, reset-password).
const FORBIDDEN_SCOPED_OPS = new Set(["findUnique", "findUniqueOrThrow"]);

function buildExtended() {
  const base = new PrismaClient({
    log:
      config.env === "development"
        ? [{ emit: "event", level: "query" }, "warn", "error"]
        : ["error"],
    datasources: { db: { url: config.databaseUrl } },
  });

  return base.$extends({
    name: "tenant-scope",
    query: {
      $allModels: {
        async $allOperations({ model, operation, args, query }) {
          const tenantScoped = TENANT_SCOPED_MODELS.has(model);
          const softDeletable = SOFT_DELETABLE_MODELS.has(model);
          if (!tenantScoped && !softDeletable) return query(args);

          const a = (args as Record<string, unknown>) ?? {};

          if (tenantScoped) {
            if (FORBIDDEN_SCOPED_OPS.has(operation)) {
              throw new AppError(
                "SCOPED_FIND_UNIQUE",
                500,
                `Use findFirst on scoped model ${model}, or rawPrisma() from shared/db-escape.ts for cross-tenant lookups by globally unique key.`,
              );
            }

            const ctx = getTenantContext();
            if (!ctx) {
              throw new AppError(
                "TENANT_CONTEXT_MISSING",
                500,
                `Query on tenant-scoped model "${model}" executed without a tenant context. Wrap the call in runInTenantContext() or use rawPrisma() if the operation is intentionally cross-tenant.`,
              );
            }

            if (WHERE_OPS.has(operation)) {
              const where = (a.where ?? {}) as Record<string, unknown>;
              a.where = { ...where, tenantId: ctx.tenantId };
            }
            if (operation === "create") {
              const data = (a.data ?? {}) as Record<string, unknown>;
              a.data = { ...data, tenantId: ctx.tenantId };
            }
            if (operation === "createMany") {
              const data = Array.isArray(a.data) ? a.data : [a.data];
              a.data = data.map((d: Record<string, unknown>) => ({
                ...d,
                tenantId: ctx.tenantId,
              }));
            }
            if (operation === "upsert") {
              const where = (a.where ?? {}) as Record<string, unknown>;
              const create = (a.create ?? {}) as Record<string, unknown>;
              a.where = { ...where, tenantId: ctx.tenantId };
              a.create = { ...create, tenantId: ctx.tenantId };
            }
          }

          // Story 10.2 — soft-delete auto-filter. Independent of tenant
          // scoping so models that aren't tenant-scoped (e.g. User in
          // Story 15.1) still get the deletedAt: null injection. Skip
          // entirely when the caller wrapped this query in
          // `runIncludeDeleted` (trash-view / restore lookup).
          if (
            softDeletable &&
            WHERE_OPS.has(operation) &&
            !isIncludeDeleted()
          ) {
            const where = (a.where ?? {}) as Record<string, unknown>;
            // Preserve any explicit `deletedAt` the caller already set
            // (e.g. trash queries done via raw paths). The default is "active
            // rows only" → `deletedAt IS NULL`.
            if (where.deletedAt === undefined) {
              a.where = { ...where, deletedAt: null };
            }
          }

          return query(a);
        },
      },
    },
  });
}

type ExtendedClient = ReturnType<typeof buildExtended>;

/// The transaction client type produced by `prisma().$transaction(async (tx) => ...)`.
/// Helpers that take a `tx` parameter from inside an extended-client transaction
/// should type it as `ExtendedTx` — the base `Prisma.TransactionClient` type
/// doesn't include the extension's auto-injection wrapper and won't accept the
/// inferred tx at the call site.
export type ExtendedTx = Parameters<
  Parameters<ExtendedClient["$transaction"]>[0]
>[0];

let _prisma: ExtendedClient | null = null;

export function prisma(): ExtendedClient {
  if (_prisma) return _prisma;
  _prisma = buildExtended();
  return _prisma;
}

export async function closeDb(): Promise<void> {
  if (_prisma) {
    await _prisma.$disconnect();
    _prisma = null;
  }
}
