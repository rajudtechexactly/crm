import { useMutation, useQueryClient } from "@tanstack/react-query";
import { api, ApiClientError } from "@/shared/api/client";
import type { TenantSettings } from "@crm/shared-types";

async function deleteLogo(): Promise<TenantSettings> {
  const res = await api.delete<TenantSettings>("/tenants/logo");
  return res.data;
}

export function useDeleteLogo() {
  const qc = useQueryClient();
  return useMutation<TenantSettings, ApiClientError>({
    mutationFn: deleteLogo,
    onSuccess: (data) => {
      qc.setQueryData(["tenant", "settings"], data);
    },
  });
}
