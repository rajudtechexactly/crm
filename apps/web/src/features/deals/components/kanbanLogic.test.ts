import { describe, expect, it } from "vitest";
import type { DealListItem, DealStageDTO } from "@crm/shared-types";
import { decideDragEnd, type DragEndLike } from "./kanbanLogic";

const stages: DealStageDTO[] = [
  { id: "stage-leadin", name: "Lead In", position: 1, probability: 10, isWon: false, isLost: false, isActive: true },
  { id: "stage-qualified", name: "Qualified", position: 2, probability: 25, isWon: false, isLost: false, isActive: true },
  { id: "stage-won", name: "Won", position: 5, probability: 100, isWon: true, isLost: false, isActive: true },
  { id: "stage-lost", name: "Lost", position: 6, probability: 0, isWon: false, isLost: true, isActive: true },
];

const dealA: DealListItem = {
  id: "deal-a",
  title: "Acme contract",
  valueCents: "1000000",
  currency: "INR",
  weightedValueCents: "100000",
  stageId: "stage-leadin",
  stageName: "Lead In",
  stageProbability: 10,
  status: "OPEN",
  ownerUserId: "user-1",
  ownerName: "Alice",
  ownerEmail: "alice@example.com",
  contactId: "contact-1",
  contactName: "Acme Inc",
  expectedCloseDate: null,
  actualCloseDate: null,
  deletedAt: null,
  deletedByUserId: null,
  updatedAt: "2026-04-23T10:00:00.000Z",
};

const deals = [dealA];

function dropOnStage(activeId: string, stageId: string): DragEndLike {
  return {
    active: { id: activeId },
    over: { id: stageId, data: { current: { type: "stage", stageId } } },
  };
}

function dropOnCard(activeId: string, overCardId: string, overCardStageId: string): DragEndLike {
  return {
    active: { id: activeId },
    over: {
      id: overCardId,
      data: { current: { type: "deal", stageId: overCardStageId } },
    },
  };
}

describe("decideDragEnd — AC1: non-terminal stage move", () => {
  it("dropping deal A from Lead In onto Qualified column → fires move directly (no confirm)", () => {
    const d = decideDragEnd(dropOnStage("deal-a", "stage-qualified"), deals, stages);
    expect(d).toEqual({
      kind: "move",
      dealId: "deal-a",
      toStageId: "stage-qualified",
    });
  });

  it("dropping onto a card in another column resolves the card's stage", () => {
    const d = decideDragEnd(
      dropOnCard("deal-a", "deal-other", "stage-qualified"),
      deals,
      stages,
    );
    expect(d).toEqual({
      kind: "move",
      dealId: "deal-a",
      toStageId: "stage-qualified",
    });
  });

  it("dropping onto the SAME stage → noop (no mutation, no history row)", () => {
    const d = decideDragEnd(dropOnStage("deal-a", "stage-leadin"), deals, stages);
    expect(d).toEqual({ kind: "noop" });
  });
});

describe("decideDragEnd — AC2: Won/Lost confirm gate", () => {
  it("dropping onto Won → returns 'confirm' with the target stage payload", () => {
    const d = decideDragEnd(dropOnStage("deal-a", "stage-won"), deals, stages);
    expect(d.kind).toBe("confirm");
    if (d.kind !== "confirm") throw new Error("guard");
    expect(d.deal.id).toBe("deal-a");
    expect(d.targetStage.id).toBe("stage-won");
    expect(d.targetStage.isWon).toBe(true);
  });

  it("dropping onto Lost → also returns 'confirm' (irreversible-audit gate)", () => {
    const d = decideDragEnd(dropOnStage("deal-a", "stage-lost"), deals, stages);
    expect(d.kind).toBe("confirm");
    if (d.kind !== "confirm") throw new Error("guard");
    expect(d.targetStage.isLost).toBe(true);
  });
});

describe("decideDragEnd — defensive cases", () => {
  it("no `over` (drop outside any droppable) → noop", () => {
    const d = decideDragEnd({ active: { id: "deal-a" }, over: null }, deals, stages);
    expect(d).toEqual({ kind: "noop" });
  });

  it("unknown deal id → noop", () => {
    const d = decideDragEnd(dropOnStage("deal-ghost", "stage-qualified"), deals, stages);
    expect(d).toEqual({ kind: "noop" });
  });

  it("unknown stage id → noop", () => {
    const d = decideDragEnd(dropOnStage("deal-a", "stage-ghost"), deals, stages);
    expect(d).toEqual({ kind: "noop" });
  });
});
