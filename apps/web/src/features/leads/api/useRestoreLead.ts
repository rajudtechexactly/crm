import { useMutation, useQueryClient } from "@tanstack/react-query";
import type { LeadListItem } from "@crm/shared-types";
import { api, ApiClientError } from "@/shared/api/client";

async function restoreLead(id: string): Promise<LeadListItem> {
  const res = await api.post<LeadListItem>(`/leads/${id}/restore`);
  return res.data;
}

export function useRestoreLead() {
  const qc = useQueryClient();
  return useMutation<LeadListItem, ApiClientError, string>({
    mutationFn: restoreLead,
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["leads", "list"] });
    },
  });
}
