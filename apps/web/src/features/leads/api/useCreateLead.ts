import { useMutation, useQueryClient } from "@tanstack/react-query";
import { api, ApiClientError } from "@/shared/api/client";
import type { LeadCreateInput, LeadListItem } from "@crm/shared-types";

async function createLead(input: LeadCreateInput): Promise<LeadListItem> {
  const res = await api.post<LeadListItem>("/leads", input);
  return res.data;
}

export function useCreateLead() {
  const qc = useQueryClient();
  return useMutation<LeadListItem, ApiClientError, LeadCreateInput>({
    mutationFn: createLead,
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["leads", "list"] });
    },
  });
}
