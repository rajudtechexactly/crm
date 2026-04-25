import { useQuery } from "@tanstack/react-query";
import type { UnreadCountResult } from "@crm/shared-types";
import { api } from "@/shared/api/client";

async function fetchUnreadCount(): Promise<UnreadCountResult> {
  const res = await api.get<UnreadCountResult>("/notifications/unread-count");
  return res.data;
}

/// Polled every 30s — story 9.4 phase-2 cadence. Background tabs don't poll
/// (no point burning battery if the bell isn't visible). When a notification
/// is marked read, the mutation hooks invalidate this key so the badge drops
/// immediately without waiting for the next tick.
export function useUnreadCount() {
  return useQuery<UnreadCountResult>({
    queryKey: ["notifications", "unread-count"],
    queryFn: fetchUnreadCount,
    refetchInterval: 30_000,
    refetchIntervalInBackground: false,
  });
}
