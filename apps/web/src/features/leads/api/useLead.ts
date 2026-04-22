import { useQuery } from "@tanstack/react-query";
import { api } from "@/shared/api/client";
import type { LeadListItem } from "@crm/shared-types";

async function fetchLead(id: string): Promise<LeadListItem> {
  const res = await api.get<LeadListItem>(`/leads/${id}`);
  return res.data;
}

export function useLead(id: string | null) {
  return useQuery<LeadListItem>({
    queryKey: ["leads", "detail", id],
    queryFn: () => fetchLead(id!),
    enabled: !!id,
  });
}
