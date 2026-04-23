import { useMutation, useQueryClient } from "@tanstack/react-query";
import { api, ApiClientError } from "@/shared/api/client";
import type { LeadAssignInput, LeadListItem } from "@crm/shared-types";

type Args = { id: string; input: LeadAssignInput };

async function assignLead({ id, input }: Args): Promise<LeadListItem> {
  const res = await api.patch<LeadListItem>(`/leads/${id}/assign`, input);
  return res.data;
}

export function useAssignLead() {
  const qc = useQueryClient();
  return useMutation<LeadListItem, ApiClientError, Args>({
    mutationFn: assignLead,
    onSuccess: (data) => {
      qc.setQueryData(["leads", "detail", data.id], data);
      qc.invalidateQueries({ queryKey: ["leads", "list"] });
    },
  });
}
