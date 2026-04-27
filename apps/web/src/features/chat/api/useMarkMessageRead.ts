import { useMutation, useQueryClient } from "@tanstack/react-query";
import { api } from "@/shared/api/client";

/**
 * Story 12.3 — mark all messages in a conversation as read by setting my
 * member.lastReadAt = now() on the server. The endpoint is now per-convo,
 * not per-message.
 */
async function markRead(conversationId: string): Promise<void> {
  await api.post(`/chat/conversations/${conversationId}/read`);
}

export function useMarkConversationRead() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: markRead,
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["chat", "conversations"] });
    },
  });
}
