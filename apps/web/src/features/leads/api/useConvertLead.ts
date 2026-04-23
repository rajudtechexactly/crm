import { useMutation, useQueryClient } from "@tanstack/react-query";
import { api, ApiClientError } from "@/shared/api/client";
import type { Contact, LeadListItem } from "@crm/shared-types";

type Result = { contact: Pick<Contact, "id" | "name" | "email" | "phone" | "company">; lead: LeadListItem };

async function convertLead(id: string): Promise<Result> {
  const res = await api.post<Result>(`/leads/${id}/convert`);
  return res.data;
}

export function useConvertLead() {
  const qc = useQueryClient();
  return useMutation<Result, ApiClientError, string>({
    mutationFn: convertLead,
    onSuccess: (data) => {
      qc.setQueryData(["leads", "detail", data.lead.id], data.lead);
      qc.invalidateQueries({ queryKey: ["leads", "list"] });
      qc.invalidateQueries({ queryKey: ["contacts", "list"] });
    },
  });
}
