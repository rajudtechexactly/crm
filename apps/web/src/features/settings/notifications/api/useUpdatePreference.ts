import { useMutation, useQueryClient } from "@tanstack/react-query";
import type {
  NotificationPreferenceRow,
  UpdateNotificationPreferenceInput,
} from "@crm/shared-types";
import { api, ApiClientError } from "@/shared/api/client";

type Args = {
  eventType: string;
  patch: UpdateNotificationPreferenceInput;
};

async function updatePreference(
  args: Args,
): Promise<NotificationPreferenceRow> {
  const res = await api.patch<NotificationPreferenceRow>(
    `/me/notification-preferences/${args.eventType}`,
    args.patch,
  );
  return res.data;
}

export function useUpdatePreference() {
  const qc = useQueryClient();
  return useMutation<NotificationPreferenceRow, ApiClientError, Args>({
    mutationFn: updatePreference,
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["notification-preferences"] });
    },
  });
}
