// Story 14.1 — Sales KPIs aggregation.
//
// One service function fans out four parallel aggregates. Tenant scoping is
// auto-injected by the prisma() extension, but we pass `tenantId` explicitly
// too — defense in depth (cross-tenant leakage now requires two bugs aligning).
// Soft-deleted deals are auto-filtered by the same extension.

import type { SalesKpisResponse } from "@crm/shared-types";
import { prisma } from "../../shared/db.js";

type Ctx = { userId: string; tenantId: string; role: string };

const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;

/** YYYY-MM-DD → JS Date at IST midnight. */
function istMidnight(yyyyMmDd: string): Date {
  // `T00:00:00+05:30` makes the parsed time zero-anchored to IST regardless
  // of the host timezone. Same convention as Invoice.issueDate handling.
  return new Date(`${yyyyMmDd}T00:00:00.000+05:30`);
}

/** YYYY-MM-DD in IST today. */
function istTodayString(): string {
  const now = Date.now();
  const istNow = new Date(now + IST_OFFSET_MS);
  return istNow.toISOString().slice(0, 10);
}

/** YYYY-MM-DD of the IST first-of-current-month. */
function istStartOfMonthString(): string {
  const now = Date.now();
  const istNow = new Date(now + IST_OFFSET_MS);
  const yyyy = istNow.getUTCFullYear();
  const mm = String(istNow.getUTCMonth() + 1).padStart(2, "0");
  return `${yyyy}-${mm}-01`;
}

export interface GetSalesKpisInput {
  from?: string;
  to?: string;
}

export async function getSalesKpis(
  ctx: Ctx,
  input: GetSalesKpisInput,
): Promise<SalesKpisResponse> {
  const fromStr = input.from ?? istStartOfMonthString();
  const toStr = input.to ?? istTodayString();
  const fromAt = istMidnight(fromStr);
  // `to` is inclusive end-of-day → exclusive next-day midnight.
  const toExclusive = new Date(istMidnight(toStr).getTime() + 24 * 3600_000);

  // MRR: always trailing-30 from "now", independent of the filter range.
  const mrrTo = new Date();
  const mrrFrom = new Date(mrrTo.getTime() - 30 * 24 * 3600_000);

  const [
    pipelineAgg,
    wonAgg,
    lostAgg,
    mrrAgg,
    currencyGroups,
  ] = await Promise.all([
    prisma().deal.aggregate({
      where: { tenantId: ctx.tenantId, status: "OPEN" },
      _sum: { valueCents: true },
      _count: true,
    }),
    prisma().deal.aggregate({
      where: {
        tenantId: ctx.tenantId,
        status: "WON",
        actualCloseDate: { gte: fromAt, lt: toExclusive },
      },
      _sum: { valueCents: true },
      _count: true,
    }),
    prisma().deal.aggregate({
      where: {
        tenantId: ctx.tenantId,
        status: "LOST",
        actualCloseDate: { gte: fromAt, lt: toExclusive },
      },
      _sum: { valueCents: true },
      _count: true,
    }),
    prisma().invoice.aggregate({
      where: {
        tenantId: ctx.tenantId,
        status: "PAID",
        issueDate: { gte: mrrFrom, lt: mrrTo },
      },
      _sum: { totalCents: true },
      _count: true,
    }),
    prisma().deal.groupBy({
      by: ["currency"],
      where: { tenantId: ctx.tenantId, status: "OPEN" },
      _count: true,
    }),
  ]);

  // Pick the most-common currency among OPEN deals; default INR. Flag if
  // multiple currencies are present.
  let currency = "INR";
  let mixedCurrencies = false;
  if (currencyGroups.length > 0) {
    mixedCurrencies = currencyGroups.length > 1;
    const top = currencyGroups
      .slice()
      .sort((a, b) => (b._count ?? 0) - (a._count ?? 0))[0]!;
    currency = top.currency;
  }

  const bigIntToString = (v: bigint | null | undefined): string =>
    (v ?? 0n).toString();

  return {
    range: { from: fromStr, to: toStr },
    currency,
    mixedCurrencies,
    mrr: {
      window: {
        from: mrrFrom.toISOString().slice(0, 10),
        to: mrrTo.toISOString().slice(0, 10),
      },
      revenueCents: bigIntToString(mrrAgg._sum.totalCents),
      paidInvoiceCount: mrrAgg._count,
    },
    pipelineValue: {
      openDealCount: pipelineAgg._count,
      valueCents: bigIntToString(pipelineAgg._sum.valueCents),
    },
    won: {
      dealCount: wonAgg._count,
      valueCents: bigIntToString(wonAgg._sum.valueCents),
    },
    lost: {
      dealCount: lostAgg._count,
      valueCents: bigIntToString(lostAgg._sum.valueCents),
    },
  };
}
