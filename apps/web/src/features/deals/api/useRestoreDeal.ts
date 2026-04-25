import { useMutation, useQueryClient } from "@tanstack/react-query";
import type { DealDetail } from "@crm/shared-types";
import { api, ApiClientError } from "@/shared/api/client";

async function restoreDeal(id: string): Promise<DealDetail> {
  const res = await api.post<DealDetail>(`/deals/${id}/restore`);
  return res.data;
}

export function useRestoreDeal() {
  const qc = useQueryClient();
  return useMutation<DealDetail, ApiClientError, string>({
    mutationFn: restoreDeal,
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["deals", "list"] });
    },
  });
}
