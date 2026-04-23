import { useMutation, useQueryClient } from "@tanstack/react-query";
import { adminApi } from "./adminClient";
import type { TenantDetail } from "@crm/shared-types";

async function suspend(id: string): Promise<TenantDetail> {
  const res = await adminApi.post<TenantDetail>(`/admin/tenants/${id}/suspend`);
  return res.data;
}

async function reactivate(id: string): Promise<TenantDetail> {
  const res = await adminApi.post<TenantDetail>(`/admin/tenants/${id}/reactivate`);
  return res.data;
}

export function useSuspendTenant() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: suspend,
    onSuccess: (data) => {
      qc.setQueryData(["admin", "tenants", "detail", data.id], data);
      qc.invalidateQueries({ queryKey: ["admin", "tenants", "list"] });
    },
  });
}

export function useReactivateTenant() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: reactivate,
    onSuccess: (data) => {
      qc.setQueryData(["admin", "tenants", "detail", data.id], data);
      qc.invalidateQueries({ queryKey: ["admin", "tenants", "list"] });
    },
  });
}
