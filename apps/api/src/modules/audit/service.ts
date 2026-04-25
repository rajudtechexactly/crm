import type { Prisma, Role } from "@crm/db";
import { prisma, type ExtendedTx } from "../../shared/db.js";
import type { Diff } from "../../shared/audit/diff.js";
import type { AuditListQuery } from "./schema.js";

type Ctx = { userId: string; tenantId: string; role: string };

type AuditAction =
  | "UPDATED"
  | "SENT"
  | "CANCELLED"
  | "DELETED"
  | "RECORDED"
  | "ROLE_CHANGED";

type AuditEntity = "INVOICE" | "PAYMENT" | "USER";

type RecordArgs = {
  action: AuditAction;
  entityType: AuditEntity;
  entityId: string;
  diff?: Diff | null;
  metadata?: Record<string, unknown> | null;
  /// Override `ctx.userId`. Used by Stripe webhook payments where the actor
  /// is the system, not a user — pass `null` explicitly. Default = ctx.userId.
  actorUserIdOverride?: string | null;
  /// Override `ctx.role` similarly. Default = ctx.role (snapshotted at write time).
  actorRoleOverride?: Role | null;
};

/// Producer-side writer. Always called inside an existing `tx` so the audit
/// row commits atomically with the business write. A producer failure rolls
/// back the action — preferred over a silent miss.
export async function record(
  ctx: Ctx,
  args: RecordArgs,
  tx: ExtendedTx,
): Promise<void> {
  const actorUserId =
    args.actorUserIdOverride === undefined
      ? ctx.userId
      : args.actorUserIdOverride;
  const actorRole =
    args.actorRoleOverride === undefined
      ? (ctx.role as Role)
      : args.actorRoleOverride;
  await tx.auditLog.create({
    data: {
      tenantId: ctx.tenantId,
      actorUserId,
      actorRole,
      action: args.action,
      entityType: args.entityType,
      entityId: args.entityId,
      diff: (args.diff ?? null) as Prisma.InputJsonValue,
      metadata: (args.metadata ?? null) as Prisma.InputJsonValue,
    } as never,
  });
}

const LIST_SELECT = {
  id: true,
  tenantId: true,
  actorUserId: true,
  actorRole: true,
  action: true,
  entityType: true,
  entityId: true,
  diff: true,
  metadata: true,
  createdAt: true,
  actor: {
    select: { id: true, name: true, email: true },
  },
} satisfies Prisma.AuditLogSelect;

type Row = Prisma.AuditLogGetPayload<{ select: typeof LIST_SELECT }>;

function toDto(row: Row) {
  return {
    id: row.id,
    actorUserId: row.actorUserId,
    actorRole: row.actorRole,
    actor: row.actor
      ? { id: row.actor.id, name: row.actor.name, email: row.actor.email }
      : null,
    action: row.action,
    entityType: row.entityType,
    entityId: row.entityId,
    diff: row.diff as Diff | null,
    metadata: row.metadata as Record<string, unknown> | null,
    createdAt: row.createdAt.toISOString(),
  };
}

export async function list(
  _ctx: Ctx,
  query: AuditListQuery,
): Promise<{ rows: ReturnType<typeof toDto>[]; total: number }> {
  const where: Prisma.AuditLogWhereInput = {};
  if (query.actorUserId) where.actorUserId = query.actorUserId;
  if (query.entityType) where.entityType = query.entityType;
  if (query.entityId) where.entityId = query.entityId;

  const skip = (query.page - 1) * query.limit;
  const [rows, total] = await Promise.all([
    prisma().auditLog.findMany({
      where,
      orderBy: { createdAt: "desc" },
      skip,
      take: query.limit,
      select: LIST_SELECT,
    }),
    prisma().auditLog.count({ where }),
  ]);
  return { rows: rows.map(toDto), total };
}

/// Helper for the FE filter dropdown — returns one entry per actor that has
/// at least one row in this tenant's audit log. Empty array if no audit
/// rows yet OR every row was a webhook (actorUserId null).
export async function actors(
  _ctx: Ctx,
): Promise<Array<{ id: string; name: string | null; email: string }>> {
  // Distinct actor ids that appear in this tenant's audit log.
  const distinct = await prisma().auditLog.findMany({
    where: { actorUserId: { not: null } },
    distinct: ["actorUserId"],
    select: { actorUserId: true },
  });
  const ids = distinct
    .map((r) => r.actorUserId)
    .filter((v): v is string => v !== null);
  if (ids.length === 0) return [];
  // User isn't tenant-scoped, so we filter by id directly. The actor ids
  // came from the tenant-scoped audit log already, so cross-tenant leak is
  // impossible here.
  const users = await prisma().user.findMany({
    where: { id: { in: ids } },
    select: { id: true, name: true, email: true },
    orderBy: { name: "asc" },
  });
  return users;
}
