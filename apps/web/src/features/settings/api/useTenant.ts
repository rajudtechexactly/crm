import { useQuery } from "@tanstack/react-query";
import { api } from "@/shared/api/client";
import type { TenantSettings } from "@crm/shared-types";

async function fetchTenant(): Promise<TenantSettings> {
  const res = await api.get<TenantSettings>("/tenants");
  return res.data;
}

export function useTenant() {
  return useQuery<TenantSettings>({
    queryKey: ["tenant", "settings"],
    queryFn: fetchTenant,
  });
}
