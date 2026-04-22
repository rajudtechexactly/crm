import type { Prisma } from "@crm/db";
import type {
  LeadActivity,
  LeadActivityCreateInput,
  LeadActivityListQuery,
} from "@crm/shared-types";
import { prisma } from "../../../shared/db.js";
import { AppError, Errors } from "../../../shared/errors.js";
import { hasRole, type Role } from "../../../shared/rbac.js";

type Ctx = { userId: string; tenantId: string; role: string };

function isAdminPlus(role: string): boolean {
  return hasRole(role as Role, "ADMIN");
}

const INCLUDE = {
  createdBy: { select: { id: true, email: true, name: true } },
  deletedBy: { select: { id: true, email: true, name: true } },
} satisfies Prisma.LeadActivityInclude;

type Row = Prisma.LeadActivityGetPayload<{ include: typeof INCLUDE }>;

function toDto(row: Row): LeadActivity {
  return {
    id: row.id,
    tenantId: row.tenantId,
    leadId: row.leadId,
    type: row.type,
    body: row.body,
    occurredAt: row.occurredAt.toISOString(),
    createdByUserId: row.createdByUserId,
    createdBy: row.createdBy
      ? {
          id: row.createdBy.id,
          email: row.createdBy.email,
          name: row.createdBy.name,
        }
      : null,
    deletedAt: row.deletedAt ? row.deletedAt.toISOString() : null,
    deletedByUserId: row.deletedByUserId,
    deletedBy: row.deletedBy
      ? {
          id: row.deletedBy.id,
          email: row.deletedBy.email,
          name: row.deletedBy.name,
        }
      : null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

/**
 * Verifies a lead exists in the caller's tenant. Auto-scoped findFirst returns
 * `null` cross-tenant — we translate that to 404 so the activity endpoints
 * surface "lead not found" for both missing and foreign-tenant ids.
 */
async function requireLeadInTenant(_ctx: Ctx, leadId: string): Promise<void> {
  const lead = await prisma().lead.findFirst({
    where: { id: leadId },
    select: { id: true },
  });
  if (!lead) throw Errors.notFound("Lead not found");
}

export async function create(
  ctx: Ctx,
  leadId: string,
  input: LeadActivityCreateInput,
): Promise<LeadActivity> {
  await requireLeadInTenant(ctx, leadId);
  const row = await prisma().leadActivity.create({
    data: {
      leadId,
      type: input.type,
      body: input.body,
      occurredAt: input.occurredAt ? new Date(input.occurredAt) : new Date(),
      createdByUserId: ctx.userId,
    } as never,
    include: INCLUDE,
  });
  return toDto(row);
}

export async function list(
  ctx: Ctx,
  leadId: string,
  query: LeadActivityListQuery,
): Promise<LeadActivity[]> {
  await requireLeadInTenant(ctx, leadId);

  // Soft-delete filter is applied at the call site (NOT a global Prisma
  // filter) so reviewers can see exactly when soft-deleted rows are read.
  // Non-ADMIN callers are silently coerced to the visible-only list — the
  // includeDeleted flag has no effect for them.
  const adminCanSeeDeleted = isAdminPlus(ctx.role) && query.includeDeleted;
  const where: Prisma.LeadActivityWhereInput = {
    leadId,
    ...(adminCanSeeDeleted ? {} : { deletedAt: null }),
  };

  const rows = await prisma().leadActivity.findMany({
    where,
    include: INCLUDE,
    orderBy: [{ occurredAt: "desc" }, { createdAt: "desc" }],
  });
  return rows.map(toDto);
}

export async function softDelete(
  ctx: Ctx,
  leadId: string,
  activityId: string,
): Promise<LeadActivity> {
  await requireLeadInTenant(ctx, leadId);

  const existing = await prisma().leadActivity.findFirst({
    where: { id: activityId, leadId },
    select: { id: true, createdByUserId: true, deletedAt: true },
  });
  if (!existing) throw Errors.notFound("Activity not found");
  if (existing.deletedAt) {
    // Already soft-deleted — idempotent fetch.
    const row = await prisma().leadActivity.findFirst({
      where: { id: activityId },
      include: INCLUDE,
    });
    return toDto(row!);
  }
  // MEMBER can correct their own typos but can't rewrite a teammate's history.
  if (existing.createdByUserId !== ctx.userId && !isAdminPlus(ctx.role)) {
    throw new AppError(
      "CANNOT_DELETE_OTHERS_ACTIVITY",
      403,
      "You can only delete activities you created",
    );
  }

  const row = await prisma().leadActivity.update({
    where: { id: existing.id },
    data: {
      deletedAt: new Date(),
      deletedByUserId: ctx.userId,
    },
    include: INCLUDE,
  });
  return toDto(row);
}
