import type { DealListItem, DealStageDTO } from "@crm/shared-types";

// Minimal shape of the dnd-kit `DragEndEvent` we actually use. Defined locally
// so this file (and its test) stays independent of @dnd-kit/core runtime.
export type DragEndLike = {
  active: { id: string | number };
  over: {
    id: string | number;
    data: { current?: { type?: string; stageId?: string } };
  } | null;
};

/// Pure decision logic for a kanban drop event. Returns one of:
///   - `noop`    — nothing to do (no drop target / unknown deal / same stage)
///   - `move`    — fire the optimistic move directly
///   - `confirm` — open the typed-confirm dialog (Won/Lost transitions)
///
/// Exported so KanbanBoard.test.tsx can unit-test it without driving real DnD —
/// dnd-kit relies on PointerEvent + getBoundingClientRect, both painful in jsdom.
export type DragDecision =
  | { kind: "noop" }
  | { kind: "move"; dealId: string; toStageId: string }
  | { kind: "confirm"; deal: DealListItem; targetStage: DealStageDTO };

export function decideDragEnd(
  event: DragEndLike,
  deals: DealListItem[],
  stages: DealStageDTO[],
): DragDecision {
  const { active, over } = event;
  if (!over) return { kind: "noop" };

  const deal = deals.find((d) => d.id === active.id);
  if (!deal) return { kind: "noop" };

  // Drop target is either a column (stage id) or another card. Either way
  // dnd-kit gives us the over-id; for cards, the stage id is on the data
  // payload that DealCard registers via `useSortable({ data: { stageId } })`.
  const toStageId = over.data.current?.stageId ?? String(over.id);

  if (toStageId === deal.stageId) return { kind: "noop" };

  const targetStage = stages.find((s) => s.id === toStageId);
  if (!targetStage) return { kind: "noop" };

  if (targetStage.isWon || targetStage.isLost) {
    return { kind: "confirm", deal, targetStage };
  }
  return { kind: "move", dealId: deal.id, toStageId };
}
