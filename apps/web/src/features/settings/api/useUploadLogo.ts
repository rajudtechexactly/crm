import { useMutation, useQueryClient } from "@tanstack/react-query";
import { api, ApiClientError } from "@/shared/api/client";
import type { TenantSettings } from "@crm/shared-types";

type Args = { file: File; onProgress?: (pct: number) => void };

async function upload({ file, onProgress }: Args): Promise<TenantSettings> {
  const fd = new FormData();
  fd.append("logo", file);
  const res = await api.post<TenantSettings>("/tenants/logo", fd, {
    headers: { "Content-Type": "multipart/form-data" },
    onUploadProgress: (e) => {
      if (onProgress && e.total) {
        onProgress(Math.round((e.loaded / e.total) * 100));
      }
    },
  });
  return res.data;
}

export function useUploadLogo() {
  const qc = useQueryClient();
  return useMutation<TenantSettings, ApiClientError, Args>({
    mutationFn: upload,
    onSuccess: (data) => {
      qc.setQueryData(["tenant", "settings"], data);
    },
  });
}
