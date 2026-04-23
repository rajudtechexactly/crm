import { useQuery } from "@tanstack/react-query";
import { api } from "@/shared/api/client";
import type { DealStageDTO } from "@crm/shared-types";

async function fetchStages(): Promise<DealStageDTO[]> {
  const res = await api.get<DealStageDTO[]>("/deal-stages");
  return res.data;
}

export function useDealStages() {
  return useQuery({
    queryKey: ["dealStages", "list"],
    queryFn: fetchStages,
    // Pipeline rarely changes — cache for 5 min so list/form pages don't refetch.
    staleTime: 5 * 60_000,
  });
}
