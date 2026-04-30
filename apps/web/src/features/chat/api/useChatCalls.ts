// Story 12.7 — call history for a conversation. Mixed inline with the
// message thread so the call timeline is part of the conversation.

import { useQuery } from "@tanstack/react-query";
import type { CallHistoryEntry } from "@crm/shared-types";
import { api } from "@/shared/api/client";

interface CallsResponse {
  rows: CallHistoryEntry[];
  meta: { page: number; limit: number; total: number };
}

async function fetchCalls(
  conversationId: string,
  page: number,
  limit: number,
): Promise<CallsResponse> {
  const res = await api.get<CallHistoryEntry[]>(
    `/chat/conversations/${conversationId}/calls`,
    { params: { page, limit } },
  );
  const meta = (res as unknown as { meta?: CallsResponse["meta"] }).meta;
  return {
    rows: res.data,
    meta: meta ?? { page, limit, total: res.data.length },
  };
}

export function useChatCalls(
  conversationId: string | null,
  page = 1,
  limit = 50,
) {
  return useQuery({
    queryKey: ["chat", "calls", conversationId, page, limit],
    queryFn: () => fetchCalls(conversationId!, page, limit),
    enabled: !!conversationId,
    staleTime: 5_000,
  });
}
