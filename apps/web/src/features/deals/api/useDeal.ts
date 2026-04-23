import { useQuery } from "@tanstack/react-query";
import { api } from "@/shared/api/client";
import type { DealDetail } from "@crm/shared-types";

async function fetchDeal(id: string): Promise<DealDetail> {
  const res = await api.get<DealDetail>(`/deals/${id}`);
  return res.data;
}

export function useDeal(id: string | undefined) {
  return useQuery({
    queryKey: ["deals", "detail", id],
    queryFn: () => fetchDeal(id!),
    enabled: !!id,
  });
}
