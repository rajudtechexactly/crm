import { useMutation, useQueryClient } from "@tanstack/react-query";
import { api, ApiClientError } from "@/shared/api/client";
import type { TenantSettings, TenantUpdateInput } from "@crm/shared-types";

async function update(input: TenantUpdateInput): Promise<TenantSettings> {
  const res = await api.patch<TenantSettings>("/tenants", input);
  return res.data;
}

export function useUpdateTenant() {
  const qc = useQueryClient();
  return useMutation<TenantSettings, ApiClientError, TenantUpdateInput>({
    mutationFn: update,
    onSuccess: (data) => {
      qc.setQueryData(["tenant", "settings"], data);
    },
  });
}
