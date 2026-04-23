import { Prisma } from "@crm/db";
import { rawPrisma } from "../../../shared/db-escape.js";
import { AppError, Errors } from "../../../shared/errors.js";
import type {
  PaginatedTenants,
  TenantDetail,
  TenantListItem,
  TenantListQuery,
  TenantUserSummary,
} from "@crm/shared-types";
import type { Role } from "@crm/shared-types";

function toListItem(row: {
  id: string;
  name: string;
  gstin: string | null;
  suspendedAt: Date | null;
  createdAt: Date;
  userCount: number;
  lastActivityAt: Date | null;
}): TenantListItem {
  return {
    id: row.id,
    name: row.name,
    gstin: row.gstin,
    userCount: row.userCount,
    lastActivityAt: row.lastActivityAt ? row.lastActivityAt.toISOString() : null,
    suspendedAt: row.suspendedAt ? row.suspendedAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
  };
}

export async function listTenants(input: TenantListQuery): Promise<PaginatedTenants> {
  const raw = rawPrisma();
  const { page, pageSize, q } = input;
  const offset = (page - 1) * pageSize;

  // ILIKE-search on name; cheap and good enough for P1. P2+ swap to trigram.
  const search = q ? `%${q}%` : null;

  // Single round-trip: tenant rows + user counts + last activity (max of
  // invoice + lead updated_at) + total count for the same filter.
  const rows = await raw.$queryRaw<
    Array<{
      id: string;
      name: string;
      gstin: string | null;
      suspended_at: Date | null;
      created_at: Date;
      user_count: bigint;
      last_activity_at: Date | null;
    }>
  >`
    SELECT
      t.id,
      t.name,
      t.gstin,
      t.suspended_at,
      t.created_at,
      (SELECT COUNT(*)::bigint FROM users u WHERE u.tenant_id = t.id) AS user_count,
      GREATEST(
        (SELECT MAX(updated_at) FROM invoices i WHERE i.tenant_id = t.id),
        (SELECT MAX(updated_at) FROM leads l WHERE l.tenant_id = t.id)
      ) AS last_activity_at
    FROM tenants t
    WHERE ${search ? Prisma.sql`t.name ILIKE ${search}` : Prisma.sql`TRUE`}
    ORDER BY t.created_at DESC
    LIMIT ${pageSize} OFFSET ${offset}
  `;

  const totalRows = await raw.$queryRaw<Array<{ count: bigint }>>`
    SELECT COUNT(*)::bigint AS count
    FROM tenants t
    WHERE ${search ? Prisma.sql`t.name ILIKE ${search}` : Prisma.sql`TRUE`}
  `;
  const total = Number(totalRows[0]?.count ?? 0n);

  return {
    items: rows.map((r) =>
      toListItem({
        id: r.id,
        name: r.name,
        gstin: r.gstin,
        suspendedAt: r.suspended_at,
        createdAt: r.created_at,
        userCount: Number(r.user_count),
        lastActivityAt: r.last_activity_at,
      }),
    ),
    page,
    pageSize,
    total,
  };
}

export async function getTenantDetail(tenantId: string): Promise<TenantDetail> {
  const raw = rawPrisma();
  const tenant = await raw.tenant.findUnique({
    where: { id: tenantId },
    select: {
      id: true,
      name: true,
      gstin: true,
      address: true,
      logoUrl: true,
      suspendedAt: true,
      createdAt: true,
    },
  });
  if (!tenant) throw Errors.notFound("Tenant not found");

  const [users, invoiceCount, leadCount, lastInvoice, lastLead] = await Promise.all([
    raw.user.findMany({
      where: { tenantId },
      orderBy: { createdAt: "asc" },
      select: {
        id: true,
        email: true,
        name: true,
        role: true,
        isVerified: true,
        createdAt: true,
      },
    }),
    raw.invoice.count({ where: { tenantId } }),
    raw.lead.count({ where: { tenantId } }),
    raw.invoice.findFirst({
      where: { tenantId },
      orderBy: { updatedAt: "desc" },
      select: { updatedAt: true },
    }),
    raw.lead.findFirst({
      where: { tenantId },
      orderBy: { updatedAt: "desc" },
      select: { updatedAt: true },
    }),
  ]);

  const lastActivityCandidates = [lastInvoice?.updatedAt, lastLead?.updatedAt].filter(
    (d): d is Date => d != null,
  );
  const lastActivityAt =
    lastActivityCandidates.length > 0
      ? new Date(Math.max(...lastActivityCandidates.map((d) => d.getTime())))
      : null;

  const userSummaries: TenantUserSummary[] = users.map((u) => ({
    id: u.id,
    email: u.email,
    name: u.name,
    role: u.role as Role,
    isVerified: u.isVerified,
    createdAt: u.createdAt.toISOString(),
  }));

  return {
    id: tenant.id,
    name: tenant.name,
    gstin: tenant.gstin,
    address: tenant.address,
    logoUrl: tenant.logoUrl,
    userCount: users.length,
    lastActivityAt: lastActivityAt ? lastActivityAt.toISOString() : null,
    suspendedAt: tenant.suspendedAt ? tenant.suspendedAt.toISOString() : null,
    createdAt: tenant.createdAt.toISOString(),
    invoiceCount,
    leadCount,
    users: userSummaries,
  };
}

export async function suspendTenant(tenantId: string): Promise<TenantDetail> {
  const raw = rawPrisma();
  const tenant = await raw.tenant.findUnique({
    where: { id: tenantId },
    select: { suspendedAt: true },
  });
  if (!tenant) throw Errors.notFound("Tenant not found");
  if (tenant.suspendedAt) {
    throw new AppError(
      "TENANT_ALREADY_SUSPENDED",
      409,
      "Tenant is already suspended",
    );
  }
  await raw.tenant.update({
    where: { id: tenantId },
    data: { suspendedAt: new Date() },
  });
  return getTenantDetail(tenantId);
}

export async function reactivateTenant(tenantId: string): Promise<TenantDetail> {
  const raw = rawPrisma();
  const tenant = await raw.tenant.findUnique({
    where: { id: tenantId },
    select: { suspendedAt: true },
  });
  if (!tenant) throw Errors.notFound("Tenant not found");
  if (!tenant.suspendedAt) {
    throw new AppError(
      "TENANT_NOT_SUSPENDED",
      409,
      "Tenant is not suspended",
    );
  }
  await raw.tenant.update({
    where: { id: tenantId },
    data: { suspendedAt: null },
  });
  return getTenantDetail(tenantId);
}
