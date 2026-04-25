import type { Prisma } from "@crm/db";
import type {
  Contact,
  ContactCreateInput,
  ContactListQuery,
  ContactUpdateInput,
} from "@crm/shared-types";
import { prisma } from "../../shared/db.js";
import { runIncludeDeleted } from "../../shared/softDelete.js";
import { AppError, Errors } from "../../shared/errors.js";

type Ctx = { userId: string; tenantId: string; role: string };

const SELECT = {
  id: true,
  tenantId: true,
  name: true,
  email: true,
  phone: true,
  company: true,
  leadId: true,
  createdByUserId: true,
  notes: true,
  deletedAt: true,
  deletedByUserId: true,
  createdAt: true,
  updatedAt: true,
} satisfies Prisma.ContactSelect;

type Row = Prisma.ContactGetPayload<{ select: typeof SELECT }>;

function toDto(row: Row): Contact {
  return {
    id: row.id,
    tenantId: row.tenantId,
    name: row.name,
    email: row.email,
    phone: row.phone,
    company: row.company,
    leadId: row.leadId,
    createdByUserId: row.createdByUserId,
    notes: row.notes,
    deletedAt: row.deletedAt ? row.deletedAt.toISOString() : null,
    deletedByUserId: row.deletedByUserId,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

async function findExistingByEmail(email: string): Promise<{
  id: string;
  name: string;
} | null> {
  return prisma().contact.findFirst({
    where: { email },
    select: { id: true, name: true },
  });
}

export async function create(
  ctx: Ctx,
  input: ContactCreateInput,
  opts: { force?: boolean } = {},
): Promise<Contact> {
  // Soft duplicate-email guard. Only checked when an email is supplied AND the
  // caller hasn't explicitly opted in via `force`.
  if (input.email && !opts.force) {
    const existing = await findExistingByEmail(input.email);
    if (existing) {
      throw new AppError(
        "DUPLICATE_CONTACT_EMAIL",
        409,
        `A contact with this email already exists in your workspace`,
        [{ field: "email", message: "Already used by another contact" }],
        { existingContactId: existing.id, existingName: existing.name },
      );
    }
  }

  const row = await prisma().contact.create({
    data: {
      name: input.name,
      email: input.email ?? null,
      phone: input.phone ?? null,
      company: input.company ?? null,
      leadId: input.leadId ?? null,
      createdByUserId: ctx.userId,
      notes: input.notes ?? null,
    } as never,
    select: SELECT,
  });
  return toDto(row);
}

export async function list(
  _ctx: Ctx,
  query: ContactListQuery,
): Promise<{ rows: Contact[]; total: number }> {
  const where: Prisma.ContactWhereInput = {};
  if (query.q && query.q.length > 0) {
    const q = query.q;
    where.OR = [
      { name: { contains: q, mode: "insensitive" } },
      { email: { contains: q, mode: "insensitive" } },
      { phone: { contains: q, mode: "insensitive" } },
    ];
  }
  if (query.leadId) where.leadId = query.leadId;

  const orderBy: Prisma.ContactOrderByWithRelationInput =
    query.sort === "name" ? { name: query.order } : { createdAt: query.order };

  const skip = (query.page - 1) * query.limit;
  const [rows, total] = await Promise.all([
    prisma().contact.findMany({
      where,
      orderBy,
      skip,
      take: query.limit,
      select: SELECT,
    }),
    prisma().contact.count({ where }),
  ]);
  return { rows: rows.map(toDto), total };
}

export async function byId(_ctx: Ctx, id: string): Promise<Contact> {
  const row = await prisma().contact.findFirst({
    where: { id },
    select: SELECT,
  });
  if (!row) throw Errors.notFound("Contact not found");
  return toDto(row);
}

export async function update(
  _ctx: Ctx,
  id: string,
  input: ContactUpdateInput,
): Promise<Contact> {
  const existing = await prisma().contact.findFirst({
    where: { id },
    select: { id: true },
  });
  if (!existing) throw Errors.notFound("Contact not found");

  const data: Prisma.ContactUpdateInput = {};
  if (input.name !== undefined) data.name = input.name;
  if (input.email !== undefined) data.email = input.email ?? null;
  if (input.phone !== undefined) data.phone = input.phone ?? null;
  if (input.company !== undefined) data.company = input.company ?? null;
  if (input.notes !== undefined) data.notes = input.notes ?? null;

  const row = await prisma().contact.update({
    where: { id: existing.id },
    data,
    select: SELECT,
  });
  return toDto(row);
}

/// Story 10.2 — soft delete. See leads/service.ts for the full reasoning.
export async function remove(ctx: Ctx, id: string): Promise<void> {
  const existing = await prisma().contact.findFirst({
    where: { id },
    select: { id: true },
  });
  if (!existing) throw Errors.notFound("Contact not found");
  await prisma().contact.update({
    where: { id: existing.id },
    data: { deletedAt: new Date(), deletedByUserId: ctx.userId },
  });
}

export async function restore(_ctx: Ctx, id: string): Promise<Contact> {
  const row = await runIncludeDeleted(async () => {
    const existing = await prisma().contact.findFirst({
      where: { id },
      select: { id: true, deletedAt: true },
    });
    if (!existing) throw Errors.notFound("Contact not found");
    if (existing.deletedAt === null) {
      const current = await prisma().contact.findFirst({
        where: { id },
        select: SELECT,
      });
      return current!;
    }
    return prisma().contact.update({
      where: { id: existing.id },
      data: { deletedAt: null, deletedByUserId: null },
      select: SELECT,
    });
  });
  return toDto(row);
}
