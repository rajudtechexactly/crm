import { useMutation, useQueryClient } from "@tanstack/react-query";
import type { ChatConversation } from "@crm/shared-types";
import { api, ApiClientError } from "@/shared/api/client";

type CreateInput =
  | { type: "DIRECT"; otherUserId: string }
  | { type: "GROUP"; name: string; memberIds: string[] };

async function createConversation(input: CreateInput): Promise<ChatConversation> {
  const res = await api.post<ChatConversation>("/chat/conversations", input);
  return res.data;
}

export function useCreateConversation() {
  const qc = useQueryClient();
  return useMutation<ChatConversation, ApiClientError, CreateInput>({
    mutationFn: createConversation,
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["chat", "conversations"] });
    },
  });
}
