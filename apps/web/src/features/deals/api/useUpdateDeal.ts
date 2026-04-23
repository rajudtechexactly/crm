import { useMutation, useQueryClient } from "@tanstack/react-query";
import { api } from "@/shared/api/client";
import type { DealDetail, DealUpdateInput } from "@crm/shared-types";

async function updateDeal(input: { id: string; data: DealUpdateInput }): Promise<DealDetail> {
  const res = await api.patch<DealDetail>(`/deals/${input.id}`, input.data);
  return res.data;
}

export function useUpdateDeal() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: updateDeal,
    onSuccess: (data) => {
      qc.setQueryData(["deals", "detail", data.id], data);
      qc.invalidateQueries({ queryKey: ["deals", "list"] });
    },
  });
}
