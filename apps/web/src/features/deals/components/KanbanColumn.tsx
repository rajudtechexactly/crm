import { useDroppable } from "@dnd-kit/core";
import { SortableContext, verticalListSortingStrategy } from "@dnd-kit/sortable";
import type { DealListItem, DealStageDTO } from "@crm/shared-types";
import { cn } from "@/shared/utils/cn";
import { DealCard } from "./DealCard";
import { StagePill } from "./StagePill";
import { formatCents } from "../utils/formatValue";

type Props = {
  stage: DealStageDTO;
  deals: DealListItem[];
};

export function KanbanColumn({ stage, deals }: Props) {
  const { setNodeRef, isOver } = useDroppable({
    id: stage.id,
    data: { type: "stage", stageId: stage.id },
  });

  // Column total — sum of valueCents for visible cards. Quick eyeballable signal
  // for "how much is sitting in this stage right now".
  const totalCents = deals.reduce((sum, d) => sum + Number(d.valueCents), 0);

  return (
    <div className="flex h-full w-72 shrink-0 snap-start flex-col rounded-xl bg-slate-100/60 p-2">
      <div className="mb-2 px-2 pt-1">
        <div className="flex items-center justify-between">
          <StagePill stage={stage} showProbability />
          <span className="text-xs font-medium text-slate-500">{deals.length}</span>
        </div>
        <div className="mt-1 text-[11px] font-mono tabular-nums text-slate-500">
          {formatCents(String(totalCents))}
        </div>
      </div>

      <SortableContext
        items={deals.map((d) => d.id)}
        strategy={verticalListSortingStrategy}
      >
        <div
          ref={setNodeRef}
          className={cn(
            "flex flex-1 flex-col gap-2 overflow-y-auto rounded-lg p-1 transition-colors",
            isOver && "bg-brand-50 ring-2 ring-brand-300 ring-inset",
          )}
        >
          {deals.length === 0 ? (
            <div className="flex h-24 items-center justify-center rounded-lg border-2 border-dashed border-slate-300 text-xs text-slate-400">
              Drop here to move
            </div>
          ) : (
            deals.map((d) => <DealCard key={d.id} deal={d} />)
          )}
        </div>
      </SortableContext>
    </div>
  );
}
