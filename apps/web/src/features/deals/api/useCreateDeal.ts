import { useMutation, useQueryClient } from "@tanstack/react-query";
import { api } from "@/shared/api/client";
import type { DealCreateInput, DealDetail } from "@crm/shared-types";

async function createDeal(input: DealCreateInput): Promise<DealDetail> {
  const res = await api.post<DealDetail>("/deals", input);
  return res.data;
}

export function useCreateDeal() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: createDeal,
    onSuccess: (data) => {
      qc.setQueryData(["deals", "detail", data.id], data);
      qc.invalidateQueries({ queryKey: ["deals", "list"] });
    },
  });
}
