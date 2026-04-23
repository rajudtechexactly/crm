import { useMemo, useState } from "react";
import {
  DndContext,
  KeyboardSensor,
  PointerSensor,
  closestCorners,
  useSensor,
  useSensors,
  type DragEndEvent,
} from "@dnd-kit/core";
import { sortableKeyboardCoordinates } from "@dnd-kit/sortable";
import { AlertTriangle } from "lucide-react";
import { toast } from "sonner";
import type { DealListItem, DealStageDTO } from "@crm/shared-types";
import { ApiClientError } from "@/shared/api/client";
import { useDeals } from "../api/useDeals";
import { useDealStages } from "../api/useDealStages";
import { useMoveDealOptimistic } from "../api/useMoveDealOptimistic";
import { KanbanColumn } from "./KanbanColumn";
import { ConfirmCloseDialog } from "./ConfirmCloseDialog";
import { decideDragEnd } from "./kanbanLogic";

const BOARD_LIMIT = 100;

export function KanbanBoard() {
  const { data: stages = [] } = useDealStages();
  // Fetch up to 100 deals for the board. Beyond that we show a banner.
  // Closed deals (Won/Lost) are still fetched so their columns aren't empty.
  const { data, isLoading } = useDeals({ page: 1, limit: BOARD_LIMIT });
  const deals = data?.rows ?? [];
  const moveMut = useMoveDealOptimistic();

  const [pendingConfirm, setPendingConfirm] = useState<{
    deal: DealListItem;
    targetStage: DealStageDTO;
  } | null>(null);

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  const dealsByStage = useMemo(() => {
    const map = new Map<string, DealListItem[]>();
    for (const s of stages) map.set(s.id, []);
    for (const d of deals) {
      const list = map.get(d.stageId);
      if (list) list.push(d);
    }
    return map;
  }, [stages, deals]);

  function fireMove(dealId: string, toStageId: string) {
    moveMut.mutate(
      { dealId, toStageId, stages },
      {
        onError: (err) => {
          if (err instanceof ApiClientError) toast.error(err.message);
          else toast.error("Couldn't move deal — change reverted.");
        },
      },
    );
  }

  function handleDragEnd(event: DragEndEvent) {
    const decision = decideDragEnd(event, deals, stages);
    if (decision.kind === "move") fireMove(decision.dealId, decision.toStageId);
    else if (decision.kind === "confirm") {
      setPendingConfirm({ deal: decision.deal, targetStage: decision.targetStage });
    }
  }

  if (isLoading) {
    return (
      <div className="flex gap-3 overflow-x-auto pb-4">
        {Array.from({ length: 4 }).map((_, i) => (
          <div key={i} className="h-64 w-72 shrink-0 animate-pulse rounded-xl bg-slate-100" />
        ))}
      </div>
    );
  }

  const overflow = (data?.meta.total ?? 0) > BOARD_LIMIT;

  return (
    <>
      {overflow && (
        <div className="mb-3 flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
          <div>
            Showing the most recent {BOARD_LIMIT} of {data?.meta.total} deals.
            Switch to the table view for the full list.
          </div>
        </div>
      )}

      <DndContext
        sensors={sensors}
        collisionDetection={closestCorners}
        onDragEnd={handleDragEnd}
      >
        <div className="flex snap-x snap-mandatory gap-3 overflow-x-auto pb-4">
          {stages.map((s) => (
            <KanbanColumn
              key={s.id}
              stage={s}
              deals={dealsByStage.get(s.id) ?? []}
            />
          ))}
        </div>
      </DndContext>

      <ConfirmCloseDialog
        open={!!pendingConfirm}
        onOpenChange={(o) => {
          if (!o) setPendingConfirm(null);
        }}
        deal={pendingConfirm?.deal ?? null}
        targetStage={pendingConfirm?.targetStage ?? null}
        pending={moveMut.isPending}
        onConfirm={() => {
          if (!pendingConfirm) return;
          fireMove(pendingConfirm.deal.id, pendingConfirm.targetStage.id);
          setPendingConfirm(null);
        }}
      />
    </>
  );
}
