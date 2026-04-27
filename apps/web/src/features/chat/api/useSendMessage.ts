import { useMutation, useQueryClient } from "@tanstack/react-query";
import type { ChatMessage } from "@crm/shared-types";
import { api, ApiClientError } from "@/shared/api/client";

async function sendMessage(input: {
  conversationId: string;
  body: string;
}): Promise<ChatMessage> {
  const res = await api.post<ChatMessage>(
    `/chat/conversations/${input.conversationId}/messages`,
    { body: input.body },
  );
  return res.data;
}

export function useSendMessage() {
  const qc = useQueryClient();
  return useMutation<
    ChatMessage,
    ApiClientError,
    { conversationId: string; body: string }
  >({
    mutationFn: sendMessage,
    onSuccess: (msg) => {
      qc.invalidateQueries({ queryKey: ["chat", "conversations"] });
      qc.invalidateQueries({
        queryKey: ["chat", "messages", msg.conversationId],
      });
    },
  });
}
