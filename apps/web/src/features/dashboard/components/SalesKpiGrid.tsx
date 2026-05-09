import { Card } from "@/shared/ui/Card";
import { Button } from "@/shared/ui/Button";
import { useSalesKpis } from "../api/useSalesKpis";
import { formatMoneyCents } from "../utils/formatMoney";
import { KpiCard } from "./KpiCard";
import type { DateRange } from "./DateRangePicker";

interface Props {
  range: DateRange;
}

const MIXED_CCY_TIP =
  "This tenant has deals in multiple currencies. Numbers are summed naively in cents — multi-currency normalization will land in a future story.";

export function SalesKpiGrid({ range }: Props) {
  const { data, isLoading, isError, isFetching, refetch } = useSalesKpis({
    from: range.from,
    to: range.to,
  });

  if (isLoading) {
    return (
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {Array.from({ length: 4 }).map((_, i) => (
          <Card key={i} className="h-[110px] animate-pulse bg-slate-100" />
        ))}
      </div>
    );
  }

  if (isError || !data) {
    return (
      <Card className="flex flex-col items-center gap-3 p-8 text-center">
        <p className="text-sm text-rose-600">Couldn't load KPIs.</p>
        <Button variant="outline" size="sm" onClick={() => void refetch()}>
          Retry
        </Button>
      </Card>
    );
  }

  const ccy = data.currency;
  const mixedTip = data.mixedCurrencies ? MIXED_CCY_TIP : undefined;

  return (
    <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
      <KpiCard
        label="MRR (proxy)"
        value={formatMoneyCents(data.mrr.revenueCents, ccy)}
        secondary={`${data.mrr.paidInvoiceCount} paid invoices · trailing 30 days`}
        tooltip="Trailing 30-day paid invoice revenue. Subscription billing isn't modeled in this build — true MRR will land when recurring invoices ship."
        tone="brand"
        fading={isFetching}
      />
      <KpiCard
        label="Pipeline"
        value={formatMoneyCents(data.pipelineValue.valueCents, ccy)}
        secondary={
          <>
            {data.pipelineValue.openDealCount} open deals
            {data.mixedCurrencies && " · mixed currencies"}
          </>
        }
        tooltip={
          mixedTip ??
          "Total value of all open deals (status = Open). Closed-won and closed-lost deals are excluded. Snapshot — not affected by the date filter."
        }
        tone="amber"
        fading={isFetching}
      />
      <KpiCard
        label="Won"
        value={formatMoneyCents(data.won.valueCents, ccy)}
        secondary={`${data.won.dealCount} deals closed-won`}
        tooltip={
          mixedTip ??
          "Deals marked Won whose actual close date falls in the selected range."
        }
        tone="emerald"
        fading={isFetching}
      />
      <KpiCard
        label="Lost"
        value={formatMoneyCents(data.lost.valueCents, ccy)}
        secondary={`${data.lost.dealCount} deals closed-lost`}
        tooltip={
          mixedTip ??
          "Deals marked Lost whose actual close date falls in the selected range."
        }
        tone="rose"
        fading={isFetching}
      />
    </div>
  );
}
