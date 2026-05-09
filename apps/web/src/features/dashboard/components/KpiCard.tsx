import type { ReactNode } from "react";
import { Info } from "lucide-react";
import { Card } from "@/shared/ui/Card";

interface Props {
  label: string;
  value: string;
  /** Small line under the value — e.g. "12 deals" or "(trailing 30 days)". */
  secondary?: ReactNode;
  /** Hover tooltip text — explainer of what the card means. */
  tooltip?: string;
  /** Card accent color. */
  tone?: "brand" | "emerald" | "rose" | "amber";
  /** Faded look while react-query is refetching. */
  fading?: boolean;
}

const TONE: Record<NonNullable<Props["tone"]>, string> = {
  brand: "bg-brand-50 text-brand-700",
  emerald: "bg-emerald-50 text-emerald-700",
  rose: "bg-rose-50 text-rose-700",
  amber: "bg-amber-50 text-amber-700",
};

export function KpiCard({
  label,
  value,
  secondary,
  tooltip,
  tone = "brand",
  fading,
}: Props) {
  return (
    <Card
      className={`p-5 transition-opacity ${fading ? "opacity-70" : ""}`}
    >
      <div className="flex items-start justify-between gap-2">
        <span
          className={`inline-flex h-7 items-center rounded-md px-2 text-[10px] font-semibold uppercase tracking-wide ${TONE[tone]}`}
        >
          {label}
        </span>
        {tooltip && (
          <span
            className="text-slate-300 transition-colors hover:text-slate-500"
            title={tooltip}
            aria-label={tooltip}
          >
            <Info className="h-3.5 w-3.5" />
          </span>
        )}
      </div>
      <div className="mt-3 text-3xl font-semibold tabular-nums tracking-tight text-slate-900">
        {value}
      </div>
      {secondary && (
        <div className="mt-1 text-xs text-slate-500">{secondary}</div>
      )}
    </Card>
  );
}
