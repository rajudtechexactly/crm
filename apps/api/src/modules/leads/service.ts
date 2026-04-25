import type { Prisma } from "@crm/db";
import type {
  LeadAssignInput,
  LeadCreateInput,
  LeadListItem,
  LeadListQuery,
  LeadUpdateInput,
} from "@crm/shared-types";
import { prisma } from "../../shared/db.js";
import { runIncludeDeleted } from "../../shared/softDelete.js";
// Cross-tenant lookup: assignee/createdBy validation needs to confirm a user
// row belongs to the *caller's* tenant. The User model is intentionally NOT in
// TENANT_SCOPED_MODELS, so the extended client wouldn't auto-scope it — we use
// it directly with an explicit `where: { tenantId, id }` filter.
import { AppError, Errors } from "../../shared/errors.js";

type Ctx = { userId: string; tenantId: string; role: string };

const LEAD_INCLUDE = {
  assignee: { select: { id: true, email: true, name: true, role: true } },
  createdBy: { select: { id: true, email: true } },
} satisfies Prisma.LeadInclude;

type RowWithIncludes = Prisma.LeadGetPayload<{ include: typeof LEAD_INCLUDE }>;

function toDto(row: RowWithIncludes): LeadListItem {
  return {
    id: row.id,
    tenantId: row.tenantId,
    name: row.name,
    email: row.email,
    phone: row.phone,
    company: row.company,
    source: row.source,
    status: row.status,
    assigneeId: row.assigneeId,
    createdByUserId: row.createdByUserId,
    convertedContactId: row.convertedContactId,
    notes: row.notes,
    deletedAt: row.deletedAt ? row.deletedAt.toISOString() : null,
    deletedByUserId: row.deletedByUserId,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    assignee: row.assignee
      ? {
          id: row.assignee.id,
          email: row.assignee.email,
          name: row.assignee.name,
          role: row.assignee.role,
        }
      : null,
    createdBy: row.createdBy
      ? { id: row.createdBy.id, email: row.createdBy.email }
      : null,
  };
}

async function assertAssigneeInTenant(
  tenantId: string,
  assigneeId: string | null | undefined,
): Promise<void> {
  if (!assigneeId) return;
  const exists = await prisma().user.findFirst({
    where: { id: assigneeId, tenantId },
    select: { id: true },
  });
  if (!exists) {
    throw new AppError(
      "ASSIGNEE_NOT_IN_TENANT",
      422,
      "Assignee must be a member of this workspace",
    );
  }
}

export async function create(
  ctx: Ctx,
  input: LeadCreateInput,
): Promise<LeadListItem> {
  await assertAssigneeInTenant(ctx.tenantId, input.assigneeId ?? null);
  // `tenantId` is auto-injected by the Prisma extension from ALS context.
  const row = await prisma().lead.create({
    data: {
      name: input.name,
      email: input.email ?? null,
      phone: input.phone ?? null,
      company: input.company ?? null,
      source: input.source ?? null,
      status: input.status ?? "NEW",
      assigneeId: input.assigneeId ?? null,
      createdByUserId: ctx.userId,
      notes: input.notes ?? null,
    } as never,
    include: LEAD_INCLUDE,
  });
  return toDto(row);
}

export async function list(
  ctx: Ctx,
  query: LeadListQuery,
): Promise<{ rows: LeadListItem[]; total: number }> {
  const where: Prisma.LeadWhereInput = {};

  if (query.q && query.q.length > 0) {
    const q = query.q;
    where.OR = [
      { name: { contains: q, mode: "insensitive" } },
      { email: { contains: q, mode: "insensitive" } },
      { phone: { contains: q, mode: "insensitive" } },
    ];
  }
  if (query.status) where.status = query.status;

  // Resolve assignee filter precedence: explicit `mine=true` always wins.
  if (query.mine) {
    where.assigneeId = ctx.userId;
  } else if (query.assigneeId === "me") {
    where.assigneeId = ctx.userId;
  } else if (query.assigneeId === "unassigned") {
    where.assigneeId = null;
  } else if (query.assigneeId) {
    where.assigneeId = query.assigneeId;
  }

  const orderBy: Prisma.LeadOrderByWithRelationInput =
    query.sort === "name"
      ? { name: query.order }
      : query.sort === "status"
        ? { status: query.order }
        : { createdAt: query.order };

  const skip = (query.page - 1) * query.limit;
  const take = query.limit;

  const [rows, total] = await Promise.all([
    prisma().lead.findMany({
      where,
      orderBy,
      skip,
      take,
      include: LEAD_INCLUDE,
    }),
    prisma().lead.count({ where }),
  ]);

  return { rows: rows.map(toDto), total };
}

export async function byId(_ctx: Ctx, id: string): Promise<LeadListItem> {
  const row = await prisma().lead.findFirst({
    where: { id },
    include: LEAD_INCLUDE,
  });
  if (!row) throw Errors.notFound("Lead not found");
  return toDto(row);
}

export async function update(
  ctx: Ctx,
  id: string,
  input: LeadUpdateInput,
): Promise<LeadListItem> {
  if (input.assigneeId !== undefined) {
    await assertAssigneeInTenant(ctx.tenantId, input.assigneeId);
  }

  // Existence check via auto-scoped findFirst (returns null cross-tenant).
  const existing = await prisma().lead.findFirst({
    where: { id },
    select: { id: true },
  });
  if (!existing) throw Errors.notFound("Lead not found");

  const data: Prisma.LeadUpdateInput = {};
  if (input.name !== undefined) data.name = input.name;
  if (input.email !== undefined) data.email = input.email ?? null;
  if (input.phone !== undefined) data.phone = input.phone ?? null;
  if (input.company !== undefined) data.company = input.company ?? null;
  if (input.source !== undefined) data.source = input.source ?? null;
  if (input.status !== undefined) data.status = input.status;
  if (input.notes !== undefined) data.notes = input.notes ?? null;
  if (input.assigneeId !== undefined) {
    data.assignee = input.assigneeId
      ? { connect: { id: input.assigneeId } }
      : { disconnect: true };
  }

  const row = await prisma().lead.update({
    where: { id: existing.id },
    data,
    include: LEAD_INCLUDE,
  });
  return toDto(row);
}

/// Story 10.2 — soft delete. Stamps `deletedAt` + `deletedByUserId`. The
/// extension auto-filter then hides this row from every default query. Use
/// the restore endpoint to bring it back.
export async function remove(ctx: Ctx, id: string): Promise<void> {
  const existing = await prisma().lead.findFirst({
    where: { id },
    select: { id: true },
  });
  if (!existing) throw Errors.notFound("Lead not found");
  await prisma().lead.update({
    where: { id: existing.id },
    data: { deletedAt: new Date(), deletedByUserId: ctx.userId },
  });
}

/// Story 10.2 — restore a soft-deleted lead. Idempotent: restoring a
/// non-deleted row returns the row unchanged. Uses `runIncludeDeleted` so the
/// find/update can reach a row that's hidden from the default scope.
export async function restore(_ctx: Ctx, id: string): Promise<LeadListItem> {
  const row = await runIncludeDeleted(async () => {
    const existing = await prisma().lead.findFirst({
      where: { id },
      select: { id: true, deletedAt: true },
    });
    if (!existing) throw Errors.notFound("Lead not found");
    if (existing.deletedAt === null) {
      const current = await prisma().lead.findFirst({
        where: { id },
        include: LEAD_INCLUDE,
      });
      return current!;
    }
    return prisma().lead.update({
      where: { id: existing.id },
      data: { deletedAt: null, deletedByUserId: null },
      include: LEAD_INCLUDE,
    });
  });
  return toDto(row);
}

/**
 * Convert a lead into a contact in one transaction:
 *   - load the lead (404 cross-tenant — extension auto-scopes)
 *   - 409 LEAD_ALREADY_CONVERTED if `convertedContactId` is already set
 *   - create a Contact carrying name/email/phone/company (skip dedupe — the
 *     conversion is intentional, even if the email already exists)
 *   - link `lead.convertedContactId = contact.id` and flip status to QUALIFIED
 */
export async function convert(
  ctx: Ctx,
  id: string,
): Promise<{
  contact: {
    id: string;
    name: string;
    email: string | null;
    phone: string | null;
    company: string | null;
  };
  lead: LeadListItem;
}> {
  const existing = await prisma().lead.findFirst({
    where: { id },
    select: {
      id: true,
      name: true,
      email: true,
      phone: true,
      company: true,
      convertedContactId: true,
    },
  });
  if (!existing) throw Errors.notFound("Lead not found");
  if (existing.convertedContactId) {
    throw new AppError(
      "LEAD_ALREADY_CONVERTED",
      409,
      "This lead has already been converted to a contact",
      undefined,
      { contactId: existing.convertedContactId },
    );
  }

  const result = await prisma().$transaction(async (tx) => {
    const contact = await tx.contact.create({
      data: {
        name: existing.name,
        email: existing.email,
        phone: existing.phone,
        company: existing.company,
        leadId: existing.id,
        createdByUserId: ctx.userId,
      } as never,
      select: {
        id: true,
        name: true,
        email: true,
        phone: true,
        company: true,
      },
    });
    const lead = await tx.lead.update({
      where: { id: existing.id },
      data: {
        convertedContactId: contact.id,
        status: "QUALIFIED",
      },
      include: LEAD_INCLUDE,
    });
    return { contact, lead };
  });

  return {
    contact: result.contact,
    lead: toDto(result.lead),
  };
}

export async function assign(
  ctx: Ctx,
  id: string,
  input: LeadAssignInput,
): Promise<LeadListItem> {
  await assertAssigneeInTenant(ctx.tenantId, input.assigneeId);
  const existing = await prisma().lead.findFirst({
    where: { id },
    select: { id: true },
  });
  if (!existing) throw Errors.notFound("Lead not found");

  const row = await prisma().lead.update({
    where: { id: existing.id },
    data: input.assigneeId
      ? { assignee: { connect: { id: input.assigneeId } } }
      : { assignee: { disconnect: true } },
    include: LEAD_INCLUDE,
  });
  return toDto(row);
}
