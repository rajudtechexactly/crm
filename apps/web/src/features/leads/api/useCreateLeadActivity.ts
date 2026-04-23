import { useMutation, useQueryClient } from "@tanstack/react-query";
import { api, ApiClientError } from "@/shared/api/client";
import type { LeadActivity, LeadActivityCreateInput } from "@crm/shared-types";

type Args = { leadId: string; input: LeadActivityCreateInput };

async function createActivity({ leadId, input }: Args): Promise<LeadActivity> {
  const res = await api.post<LeadActivity>(
    `/leads/${leadId}/activities`,
    input,
  );
  return res.data;
}

export function useCreateLeadActivity() {
  const qc = useQueryClient();
  return useMutation<LeadActivity, ApiClientError, Args>({
    mutationFn: createActivity,
    onSuccess: (_data, { leadId }) => {
      // Invalidate every includeDeleted variant for this lead so the timeline
      // refetches and the new row appears at the top.
      qc.invalidateQueries({
        queryKey: ["leads", "detail", leadId, "activities"],
      });
    },
  });
}
