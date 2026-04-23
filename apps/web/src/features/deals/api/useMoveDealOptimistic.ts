import { useMutation, useQueryClient } from "@tanstack/react-query";
import { api } from "@/shared/api/client";
import type { DealDetail, DealListItem, DealStageDTO } from "@crm/shared-types";

type Vars = {
  dealId: string;
  toStageId: string;
  /// All known stages so we can recompute weightedValueCents in the cache
  /// without a roundtrip. Caller passes from `useDealStages().data`.
  stages: DealStageDTO[];
};

async function moveDeal(input: Vars): Promise<DealDetail> {
  const res = await api.patch<DealDetail>(`/deals/${input.dealId}`, {
    stageId: input.toStageId,
  });
  return res.data;
}

/// Re-applies the server's forecast math (BigInt-safe enough for JS Number
/// since values fit in safe-int range). Returns the new weightedValueCents
/// as a string to match the wire format.
function recomputeWeighted(valueCentsStr: string, probability: number): string {
  // Use BigInt to keep parity with the server (which divides via BigInt).
  const v = BigInt(valueCentsStr);
  const w = (v * BigInt(probability)) / 100n;
  return w.toString();
}

export function useMoveDealOptimistic() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: moveDeal,
    onMutate: async (vars) => {
      // Pause any in-flight list refetches so they don't clobber the optimistic
      // edit. Snapshot every list query so onError can roll back exactly.
      await qc.cancelQueries({ queryKey: ["deals", "list"] });
      const targetStage = vars.stages.find((s) => s.id === vars.toStageId);
      if (!targetStage) return { snapshots: [] as Array<[unknown, unknown]> };

      const snapshots: Array<[unknown, unknown]> = [];
      const lists = qc.getQueriesData<{
        rows: DealListItem[];
        meta: { page: number; limit: number; total: number };
      }>({ queryKey: ["deals", "list"] });

      for (const [key, value] of lists) {
        snapshots.push([key, value]);
        if (!value) continue;
        const next = {
          ...value,
          rows: value.rows.map((r) =>
            r.id === vars.dealId
              ? {
                  ...r,
                  stageId: targetStage.id,
                  stageName: targetStage.name,
                  stageProbability: targetStage.probability,
                  weightedValueCents: recomputeWeighted(
                    r.valueCents,
                    targetStage.probability,
                  ),
                  status: targetStage.isWon
                    ? "WON"
                    : targetStage.isLost
                      ? "LOST"
                      : "OPEN",
                }
              : r,
          ),
        };
        qc.setQueryData(key, next);
      }
      return { snapshots };
    },
    onError: (_err, _vars, ctx) => {
      // Roll back every snapshot we took.
      if (!ctx) return;
      for (const [key, value] of ctx.snapshots) {
        qc.setQueryData(key as readonly unknown[], value as never);
      }
    },
    onSuccess: (deal) => {
      // Don't invalidate the list — that triggers a refetch + flicker. The
      // optimistic cache edit is already correct because the server applied
      // the same transition. Just refresh the detail cache.
      qc.setQueryData(["deals", "detail", deal.id], deal);
    },
  });
}
