import { useMutation, useQueryClient } from "@tanstack/react-query";
import type {
  ChatAttachmentUploadResult,
  ChatMessage,
} from "@crm/shared-types";
import { api, ApiClientError } from "@/shared/api/client";

interface SendInput {
  conversationId: string;
  body: string;
  /** Story 12.5 — optional file attachment (already uploaded). */
  attachment?: ChatAttachmentUploadResult;
}

async function sendMessage(input: SendInput): Promise<ChatMessage> {
  const payload: Record<string, unknown> = { body: input.body };
  if (input.attachment) {
    payload.attachmentUrl = input.attachment.url;
    payload.attachmentMimeType = input.attachment.mimeType;
    payload.attachmentName = input.attachment.name;
    payload.attachmentSizeBytes = input.attachment.sizeBytes;
    payload.attachmentWidth = input.attachment.width;
    payload.attachmentHeight = input.attachment.height;
  }
  const res = await api.post<ChatMessage>(
    `/chat/conversations/${input.conversationId}/messages`,
    payload,
  );
  return res.data;
}

export function useSendMessage() {
  const qc = useQueryClient();
  return useMutation<ChatMessage, ApiClientError, SendInput>({
    mutationFn: sendMessage,
    onSuccess: (msg) => {
      qc.invalidateQueries({ queryKey: ["chat", "conversations"] });
      qc.invalidateQueries({
        queryKey: ["chat", "messages", msg.conversationId],
      });
    },
  });
}
