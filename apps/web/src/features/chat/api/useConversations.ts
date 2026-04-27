import { useQuery } from "@tanstack/react-query";
import type { ChatConversation } from "@crm/shared-types";
import { api } from "@/shared/api/client";

async function fetchConversations(): Promise<ChatConversation[]> {
  const res = await api.get<ChatConversation[]>("/chat/conversations");
  return res.data;
}

export function useConversations() {
  return useQuery({
    queryKey: ["chat", "conversations"],
    queryFn: fetchConversations,
    // Stale-while-revalidate; the WS push handler invalidates this key on
    // chat:message:new + chat:conversation:added so the list re-orders +
    // unread counts refresh in real time.
    staleTime: 10_000,
    refetchOnWindowFocus: true,
  });
}
