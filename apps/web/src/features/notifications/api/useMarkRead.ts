import { useMutation, useQueryClient } from "@tanstack/react-query";
import type { Notification } from "@crm/shared-types";
import { api, ApiClientError } from "@/shared/api/client";

async function markRead(id: string): Promise<Notification> {
  const res = await api.post<Notification>(`/notifications/${id}/read`);
  return res.data;
}

export function useMarkRead() {
  const qc = useQueryClient();
  return useMutation<Notification, ApiClientError, string>({
    mutationFn: markRead,
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["notifications", "unread-count"] });
      qc.invalidateQueries({ queryKey: ["notifications", "list"] });
    },
  });
}
