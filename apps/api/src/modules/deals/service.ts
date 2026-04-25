import type { Prisma } from "@crm/db";
import type {
  DealCreateInput,
  DealDetail,
  DealListItem,
  DealListQuery,
  DealStageHistoryEntry,
  DealStatus,
  DealUpdateInput,
  PaginatedDeals,
} from "@crm/shared-types";
import { prisma } from "../../shared/db.js";
import { runIncludeDeleted } from "../../shared/softDelete.js";
import { AppError, Errors } from "../../shared/errors.js";
import { weight } from "./forecast.js";
import * as invoiceService from "../invoices/service.js";

type Ctx = { userId: string; tenantId: string; role: string };

const STAGE_SELECT = {
  id: true,
  name: true,
  position: true,
  probability: true,
  isWon: true,
  isLost: true,
} satisfies Prisma.DealStageSelect;

const DEAL_INCLUDE = {
  stage: { select: STAGE_SELECT },
  contact: { select: { id: true, name: true } },
  owner: { select: { id: true, name: true, email: true } },
} satisfies Prisma.DealInclude;

type DealRow = Prisma.DealGetPayload<{ include: typeof DEAL_INCLUDE }>;

function toListItem(row: DealRow): DealListItem {
  const w = weight(row.valueCents, row.stage.probability);
  return {
    id: row.id,
    title: row.title,
    valueCents: row.valueCents.toString(),
    currency: row.currency,
    weightedValueCents: w.toString(),
    stageId: row.stage.id,
    stageName: row.stage.name,
    stageProbability: row.stage.probability,
    status: row.status as DealStatus,
    ownerUserId: row.owner.id,
    ownerName: row.owner.name,
    ownerEmail: row.owner.email,
    contactId: row.contact.id,
    contactName: row.contact.name,
    expectedCloseDate: row.expectedCloseDate
      ? row.expectedCloseDate.toISOString().slice(0, 10)
      : null,
    actualCloseDate: row.actualCloseDate
      ? row.actualCloseDate.toISOString().slice(0, 10)
      : null,
    deletedAt: row.deletedAt ? row.deletedAt.toISOString() : null,
    deletedByUserId: row.deletedByUserId,
    updatedAt: row.updatedAt.toISOString(),
  };
}

function toHistoryEntry(row: {
  id: string;
  fromStageId: string | null;
  toStageId: string;
  movedByUserId: string;
  note: string | null;
  createdAt: Date;
  fromStage: { name: string } | null;
  toStage: { name: string };
  movedBy: { name: string | null };
}): DealStageHistoryEntry {
  return {
    id: row.id,
    fromStageId: row.fromStageId,
    fromStageName: row.fromStage?.name ?? null,
    toStageId: row.toStageId,
    toStageName: row.toStage.name,
    movedByUserId: row.movedByUserId,
    movedByName: row.movedBy.name,
    note: row.note,
    createdAt: row.createdAt.toISOString(),
  };
}

/// Today as midnight UTC, used when a stage transition flips the deal closed.
function todayDate(): Date {
  const d = new Date();
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
}

function deriveCloseFields(stage: { isWon: boolean; isLost: boolean }): {
  status: DealStatus;
  actualCloseDate: Date | null;
} {
  if (stage.isWon) return { status: "WON", actualCloseDate: todayDate() };
  if (stage.isLost) return { status: "LOST", actualCloseDate: todayDate() };
  return { status: "OPEN", actualCloseDate: null };
}

// User isn't in TENANT_SCOPED_MODELS (login needs cross-tenant lookup), so we
// filter on tenantId explicitly when validating an owner assignment.
async function assertOwnerInTenant(
  tenantId: string,
  userId: string,
): Promise<{ id: string } | null> {
  return prisma().user.findFirst({
    where: { id: userId, tenantId },
    select: { id: true },
  });
}

export async function listStages(ctx: Ctx) {
  // DealStage is intentionally NOT auto-scoped (see shared/db.ts) — seeding
  // happens cross-tenant at signup. Filter on tenantId manually here.
  const rows = await prisma().dealStage.findMany({
    where: { tenantId: ctx.tenantId, isActive: true },
    orderBy: { position: "asc" },
    select: STAGE_SELECT,
  });
  return rows.map((s) => ({ ...s, isActive: true }));
}

export async function create(ctx: Ctx, input: DealCreateInput): Promise<DealDetail> {
  const stage = await prisma().dealStage.findFirst({
    where: { id: input.stageId, tenantId: ctx.tenantId, isActive: true },
    select: { id: true, isWon: true, isLost: true },
  });
  if (!stage) throw new AppError("STAGE_NOT_FOUND", 404, "Stage not found");

  const contact = await prisma().contact.findFirst({
    where: { id: input.contactId },
    select: { id: true },
  });
  if (!contact) throw new AppError("CONTACT_NOT_FOUND", 404, "Contact not found");

  if (input.leadId) {
    const lead = await prisma().lead.findFirst({
      where: { id: input.leadId },
      select: { id: true },
    });
    if (!lead) throw new AppError("LEAD_NOT_FOUND", 404, "Lead not found");
  }

  if (input.ownerUserId) {
    const owner = await assertOwnerInTenant(ctx.tenantId, input.ownerUserId);
    if (!owner) {
      throw new AppError("OWNER_NOT_IN_TENANT", 422, "Owner must be a member of this workspace");
    }
  }

  const ownerUserId = input.ownerUserId ?? ctx.userId;
  const close = deriveCloseFields(stage);

  // Tx: create deal + initial history row atomically. The Prisma extension
  // auto-injects tenantId on every scoped create.
  const created = await prisma().$transaction(async (tx) => {
    // `tenantId` is auto-injected by the Prisma extension from ALS context.
    const deal = await tx.deal.create({
      data: {
        title: input.title,
        valueCents: BigInt(input.valueCents),
        currency: input.currency ?? "INR",
        stageId: input.stageId,
        contactId: input.contactId,
        leadId: input.leadId ?? null,
        ownerUserId,
        expectedCloseDate: input.expectedCloseDate
          ? new Date(input.expectedCloseDate)
          : null,
        actualCloseDate: close.actualCloseDate,
        status: close.status,
        createdByUserId: ctx.userId,
      } as never,
    });
    await tx.dealStageHistory.create({
      data: {
        dealId: deal.id,
        fromStageId: null,
        toStageId: deal.stageId,
        movedByUserId: ctx.userId,
        note: null,
      } as never,
    });
    return deal;
  });

  return loadDetail(ctx, created.id);
}

export async function list(_ctx: Ctx, query: DealListQuery): Promise<PaginatedDeals> {
  const { page, limit, stageId, ownerUserId, status, q } = query;
  const where: Prisma.DealWhereInput = {
    ...(stageId ? { stageId } : {}),
    ...(ownerUserId ? { ownerUserId } : {}),
    ...(status ? { status } : {}),
    ...(q ? { title: { contains: q, mode: "insensitive" as const } } : {}),
  };

  const [rows, total] = await Promise.all([
    prisma().deal.findMany({
      where,
      include: DEAL_INCLUDE,
      orderBy: { updatedAt: "desc" },
      skip: (page - 1) * limit,
      take: limit,
    }),
    prisma().deal.count({ where }),
  ]);

  return {
    rows: rows.map(toListItem),
    meta: { page, limit, total },
  };
}

async function loadDetail(_ctx: Ctx, id: string): Promise<DealDetail> {
  const deal = await prisma().deal.findFirst({
    where: { id },
    include: {
      ...DEAL_INCLUDE,
      history: {
        orderBy: { createdAt: "desc" },
        include: {
          fromStage: { select: { name: true } },
          toStage: { select: { name: true } },
          movedBy: { select: { name: true } },
        },
      },
    },
  });
  if (!deal) throw Errors.notFound("Deal not found");

  const item = toListItem(deal);
  return {
    ...item,
    leadId: deal.leadId,
    createdByUserId: deal.createdByUserId,
    createdAt: deal.createdAt.toISOString(),
    history: deal.history.map(toHistoryEntry),
  };
}

export async function get(ctx: Ctx, id: string): Promise<DealDetail> {
  return loadDetail(ctx, id);
}

export async function update(
  ctx: Ctx,
  id: string,
  input: DealUpdateInput,
): Promise<DealDetail> {
  const existing = await prisma().deal.findFirst({
    where: { id },
    select: { id: true, stageId: true },
  });
  if (!existing) throw Errors.notFound("Deal not found");

  // Stage transition path: validate new stage, and inside the same tx insert
  // a history row + flip status/actualCloseDate per stage flags.
  let stageChange: {
    fromStageId: string;
    toStageId: string;
    note: string | null;
    derived: ReturnType<typeof deriveCloseFields>;
  } | null = null;
  if (input.stageId && input.stageId !== existing.stageId) {
    const stage = await prisma().dealStage.findFirst({
      where: { id: input.stageId, isActive: true },
      select: { id: true, isWon: true, isLost: true },
    });
    if (!stage) throw new AppError("STAGE_NOT_FOUND", 404, "Stage not found");
    stageChange = {
      fromStageId: existing.stageId,
      toStageId: stage.id,
      note: input.note ?? null,
      derived: deriveCloseFields(stage),
    };
  }

  if (input.ownerUserId) {
    const owner = await assertOwnerInTenant(ctx.tenantId, input.ownerUserId);
    if (!owner) {
      throw new AppError("OWNER_NOT_IN_TENANT", 422, "Owner must be a member of this workspace");
    }
  }

  if (input.leadId) {
    const lead = await prisma().lead.findFirst({
      where: { id: input.leadId },
      select: { id: true },
    });
    if (!lead) throw new AppError("LEAD_NOT_FOUND", 404, "Lead not found");
  }

  await prisma().$transaction(async (tx) => {
    const data: Prisma.DealUpdateInput = {};
    if (input.title !== undefined) data.title = input.title;
    if (input.valueCents !== undefined) data.valueCents = BigInt(input.valueCents);
    if (input.currency !== undefined) data.currency = input.currency;
    if (input.expectedCloseDate !== undefined) {
      data.expectedCloseDate = input.expectedCloseDate
        ? new Date(input.expectedCloseDate)
        : null;
    }
    if (input.leadId !== undefined) {
      data.lead = input.leadId
        ? { connect: { id: input.leadId } }
        : { disconnect: true };
    }
    if (input.ownerUserId !== undefined) {
      data.owner = { connect: { id: input.ownerUserId } };
    }
    if (stageChange) {
      data.stage = { connect: { id: stageChange.toStageId } };
      data.status = stageChange.derived.status;
      data.actualCloseDate = stageChange.derived.actualCloseDate;
    }

    await tx.deal.update({ where: { id }, data });

    if (stageChange) {
      await tx.dealStageHistory.create({
        data: {
          dealId: id,
          fromStageId: stageChange.fromStageId,
          toStageId: stageChange.toStageId,
          movedByUserId: ctx.userId,
          note: stageChange.note,
        } as never,
      });
    }
  });

  return loadDetail(ctx, id);
}

/// Story 10.2 — soft delete. See leads/service.ts for the full reasoning.
export async function remove(ctx: Ctx, id: string): Promise<void> {
  const existing = await prisma().deal.findFirst({
    where: { id },
    select: { id: true },
  });
  if (!existing) throw Errors.notFound("Deal not found");
  await prisma().deal.update({
    where: { id: existing.id },
    data: { deletedAt: new Date(), deletedByUserId: ctx.userId },
  });
}

export async function restore(ctx: Ctx, id: string): Promise<DealDetail> {
  await runIncludeDeleted(async () => {
    const existing = await prisma().deal.findFirst({
      where: { id },
      select: { id: true, deletedAt: true },
    });
    if (!existing) throw Errors.notFound("Deal not found");
    if (existing.deletedAt !== null) {
      await prisma().deal.update({
        where: { id: existing.id },
        data: { deletedAt: null, deletedByUserId: null },
      });
    }
  });
  return loadDetail(ctx, id);
}

const DEFAULT_INVOICE_TAX_RATE_PCT = 18;
const DEFAULT_PAYMENT_TERMS_DAYS = 30;

function todayPlusDaysISO(days: number): string {
  const d = new Date();
  const t = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
  t.setUTCDate(t.getUTCDate() + days);
  return t.toISOString().slice(0, 10);
}

export async function convertToInvoice(
  ctx: Ctx,
  id: string,
): Promise<{ invoiceId: string }> {
  const deal = await prisma().deal.findFirst({
    where: { id },
    include: { contact: { select: { name: true, email: true } } },
  });
  if (!deal) throw Errors.notFound("Deal not found");
  if (deal.status !== "WON") {
    throw new AppError(
      "DEAL_NOT_WON",
      409,
      "Only WON deals can be converted to invoices",
    );
  }

  // Delegate to the invoice service so numbering / GST split / audit log /
  // customerSnapshot freeze stay honest. address + gstin left undefined —
  // user fills them on the invoice form.
  const created = await invoiceService.create(ctx, {
    customerSnapshot: {
      name: deal.contact.name,
      ...(deal.contact.email ? { email: deal.contact.email } : {}),
    },
    issueDate: todayPlusDaysISO(0),
    dueDate: todayPlusDaysISO(DEFAULT_PAYMENT_TERMS_DAYS),
    currency: deal.currency,
    notes: `Created from deal: ${deal.title}`,
    lines: [
      {
        description: deal.title,
        quantity: "1",
        unitPriceCents: Number(deal.valueCents),
        taxRatePercent: DEFAULT_INVOICE_TAX_RATE_PCT,
      },
    ],
  });

  return { invoiceId: created.id };
}
