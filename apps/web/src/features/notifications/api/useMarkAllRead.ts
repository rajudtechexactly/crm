import { useMutation, useQueryClient } from "@tanstack/react-query";
import type { MarkAllReadResult } from "@crm/shared-types";
import { api, ApiClientError } from "@/shared/api/client";

async function markAllRead(): Promise<MarkAllReadResult> {
  const res = await api.post<MarkAllReadResult>("/notifications/read-all");
  return res.data;
}

export function useMarkAllRead() {
  const qc = useQueryClient();
  return useMutation<MarkAllReadResult, ApiClientError, void>({
    mutationFn: markAllRead,
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["notifications", "unread-count"] });
      qc.invalidateQueries({ queryKey: ["notifications", "list"] });
    },
  });
}
