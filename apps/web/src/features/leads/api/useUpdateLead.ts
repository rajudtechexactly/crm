import { useMutation, useQueryClient } from "@tanstack/react-query";
import { api, ApiClientError } from "@/shared/api/client";
import type { LeadListItem, LeadUpdateInput } from "@crm/shared-types";

type Args = { id: string; input: LeadUpdateInput };

async function updateLead({ id, input }: Args): Promise<LeadListItem> {
  const res = await api.patch<LeadListItem>(`/leads/${id}`, input);
  return res.data;
}

export function useUpdateLead() {
  const qc = useQueryClient();
  return useMutation<LeadListItem, ApiClientError, Args>({
    mutationFn: updateLead,
    onSuccess: (data) => {
      qc.setQueryData(["leads", "detail", data.id], data);
      qc.invalidateQueries({ queryKey: ["leads", "list"] });
    },
  });
}
