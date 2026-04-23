import { useMutation, useQueryClient } from "@tanstack/react-query";
import { api, ApiClientError } from "@/shared/api/client";
import type { LeadActivity } from "@crm/shared-types";

type Args = { leadId: string; activityId: string };

async function deleteActivity({ leadId, activityId }: Args): Promise<LeadActivity> {
  const res = await api.delete<LeadActivity>(
    `/leads/${leadId}/activities/${activityId}`,
  );
  return res.data;
}

export function useDeleteLeadActivity() {
  const qc = useQueryClient();
  return useMutation<LeadActivity, ApiClientError, Args>({
    mutationFn: deleteActivity,
    onSuccess: (_data, { leadId }) => {
      qc.invalidateQueries({
        queryKey: ["leads", "detail", leadId, "activities"],
      });
    },
  });
}
