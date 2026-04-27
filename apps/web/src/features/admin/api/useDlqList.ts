import { useQuery } from "@tanstack/react-query";
import type { DlqListResponse } from "@crm/shared-types";
import { adminApi } from "./adminClient";

async function fetchDlq(limit: number): Promise<DlqListResponse> {
  const res = await adminApi.get<DlqListResponse>("/admin/dlq", {
    params: { limit },
  });
  return res.data;
}

export function useDlqList(limit = 50) {
  return useQuery({
    queryKey: ["admin", "dlq", { limit }],
    queryFn: () => fetchDlq(limit),
    staleTime: 5_000,
    refetchInterval: 30_000,
  });
}
