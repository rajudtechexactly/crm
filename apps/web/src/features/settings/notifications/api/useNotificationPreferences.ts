import { useQuery } from "@tanstack/react-query";
import type { NotificationPreferencesResponse } from "@crm/shared-types";
import { api } from "@/shared/api/client";

async function fetchPreferences(): Promise<NotificationPreferencesResponse> {
  const res = await api.get<NotificationPreferencesResponse>(
    "/me/notification-preferences",
  );
  return res.data;
}

export function useNotificationPreferences() {
  return useQuery<NotificationPreferencesResponse>({
    queryKey: ["notification-preferences"],
    queryFn: fetchPreferences,
  });
}
