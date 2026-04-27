import { useMutation } from "@tanstack/react-query";
import type { ChatAttachmentUploadResult } from "@crm/shared-types";
import { api, ApiClientError } from "@/shared/api/client";

async function upload(file: File): Promise<ChatAttachmentUploadResult> {
  const fd = new FormData();
  fd.append("file", file);
  // Don't set Content-Type — let the browser pick the correct
  // multipart/form-data boundary.
  const res = await api.post<ChatAttachmentUploadResult>("/chat/uploads", fd, {
    headers: { "Content-Type": "multipart/form-data" },
  });
  return res.data;
}

export function useUploadAttachment() {
  return useMutation<ChatAttachmentUploadResult, ApiClientError, File>({
    mutationFn: upload,
  });
}
