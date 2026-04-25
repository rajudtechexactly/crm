import { useQuery } from "@tanstack/react-query";
import { api } from "@/shared/api/client";
import type { DealListItem, DealListQuery } from "@crm/shared-types";

type Result = { rows: DealListItem[]; meta: { page: number; limit: number; total: number } };

async function fetchDeals(query: DealListQuery): Promise<Result> {
  const params: Record<string, string | number> = {
    page: query.page,
    limit: query.limit,
  };
  if (query.stageId) params.stageId = query.stageId;
  if (query.ownerUserId) params.ownerUserId = query.ownerUserId;
  if (query.status) params.status = query.status;
  if (query.q) params.q = query.q;
  if (query.includeDeleted) params.includeDeleted = "true";
  const res = await api.get<DealListItem[]>("/deals", { params });
  const meta = (res as unknown as { meta?: { page: number; limit: number; total: number } }).meta;
  return {
    rows: res.data,
    meta: meta ?? { page: query.page, limit: query.limit, total: res.data.length },
  };
}

export function useDeals(query: DealListQuery) {
  return useQuery({
    queryKey: ["deals", "list", query],
    queryFn: () => fetchDeals(query),
    staleTime: 10_000,
  });
}
