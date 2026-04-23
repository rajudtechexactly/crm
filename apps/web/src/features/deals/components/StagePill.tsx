import type { DealStageDTO } from "@crm/shared-types";
import { cn } from "@/shared/utils/cn";

const POSITION_TINT: Record<number, string> = {
  1: "bg-slate-50 text-slate-700 ring-slate-200",
  2: "bg-sky-50 text-sky-700 ring-sky-200",
  3: "bg-indigo-50 text-indigo-700 ring-indigo-200",
  4: "bg-amber-50 text-amber-700 ring-amber-200",
};

type Props = {
  stage: Pick<DealStageDTO, "name" | "position" | "probability" | "isWon" | "isLost">;
  showProbability?: boolean;
};

export function StagePill({ stage, showProbability = true }: Props) {
  const tint = stage.isWon
    ? "bg-emerald-50 text-emerald-700 ring-emerald-200"
    : stage.isLost
      ? "bg-rose-50 text-rose-700 ring-rose-200"
      : POSITION_TINT[stage.position] ?? "bg-slate-50 text-slate-700 ring-slate-200";

  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-[11px] font-medium ring-1 ring-inset",
        tint,
      )}
    >
      <span className="uppercase tracking-wide">{stage.name}</span>
      {showProbability && (
        <span className="rounded-sm bg-white/60 px-1 text-[10px] font-mono tabular-nums text-current/80">
          {stage.probability}%
        </span>
      )}
    </span>
  );
}
