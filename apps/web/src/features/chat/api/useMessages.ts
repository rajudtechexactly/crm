import { useQuery } from "@tanstack/react-query";
import type { ChatMessage } from "@crm/shared-types";
import { api } from "@/shared/api/client";

interface MessagesResponse {
  rows: ChatMessage[];
  meta: { page: number; limit: number; total: number };
}

async function fetchMessages(
  conversationId: string,
  page: number,
  limit: number,
): Promise<MessagesResponse> {
  const res = await api.get<ChatMessage[]>(
    `/chat/conversations/${conversationId}/messages`,
    { params: { page, limit } },
  );
  const meta = (res as unknown as { meta?: MessagesResponse["meta"] }).meta;
  return {
    rows: res.data,
    meta: meta ?? { page, limit, total: res.data.length },
  };
}

export function useMessages(
  conversationId: string | null,
  page = 1,
  limit = 50,
) {
  return useQuery({
    queryKey: ["chat", "messages", conversationId, page, limit],
    queryFn: () => fetchMessages(conversationId!, page, limit),
    enabled: !!conversationId,
    staleTime: 5_000,
  });
}
