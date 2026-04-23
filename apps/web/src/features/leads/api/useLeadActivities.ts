import { useQuery } from "@tanstack/react-query";
import { api } from "@/shared/api/client";
import type { LeadActivity } from "@crm/shared-types";

async function fetchActivities(
  leadId: string,
  includeDeleted: boolean,
): Promise<LeadActivity[]> {
  const res = await api.get<LeadActivity[]>(
    `/leads/${leadId}/activities`,
    includeDeleted ? { params: { includeDeleted: "true" } } : undefined,
  );
  return res.data;
}

export function useLeadActivities(leadId: string | null, includeDeleted = false) {
  return useQuery<LeadActivity[]>({
    queryKey: ["leads", "detail", leadId, "activities", { includeDeleted }],
    queryFn: () => fetchActivities(leadId!, includeDeleted),
    enabled: !!leadId,
  });
}
