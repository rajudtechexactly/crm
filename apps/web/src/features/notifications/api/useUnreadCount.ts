import { useQuery } from "@tanstack/react-query";
import type { UnreadCountResult } from "@crm/shared-types";
import { api } from "@/shared/api/client";
import { useChatSocket } from "@/features/chat/socket/useChatSocket";

async function fetchUnreadCount(): Promise<UnreadCountResult> {
  const res = await api.get<UnreadCountResult>("/notifications/unread-count");
  return res.data;
}

/// Story 13.1+13.2 — WS push handles real-time updates when the chat socket
/// is connected. We suspend the 30s poll in that case (the
/// `notification:new` subscriber invalidates this query on each push). When
/// the socket is anything other than connected (idle, connecting, error),
/// the 30s poll resumes — that's the AC3 fallback path.
export function useUnreadCount() {
  const status = useChatSocket((s) => s.status);
  return useQuery<UnreadCountResult>({
    queryKey: ["notifications", "unread-count"],
    queryFn: fetchUnreadCount,
    refetchInterval: status === "connected" ? false : 30_000,
    refetchIntervalInBackground: false,
  });
}
