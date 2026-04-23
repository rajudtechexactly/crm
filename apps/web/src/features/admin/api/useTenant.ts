import { useQuery } from "@tanstack/react-query";
import { adminApi } from "./adminClient";
import type { TenantDetail } from "@crm/shared-types";

async function fetchTenant(id: string): Promise<TenantDetail> {
  const res = await adminApi.get<TenantDetail>(`/admin/tenants/${id}`);
  return res.data;
}

export function useTenant(id: string | undefined) {
  return useQuery({
    queryKey: ["admin", "tenants", "detail", id],
    queryFn: () => fetchTenant(id!),
    enabled: !!id,
  });
}
