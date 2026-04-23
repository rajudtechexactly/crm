import { useQuery } from "@tanstack/react-query";
import { adminApi } from "./adminClient";
import type { PaginatedTenants } from "@crm/shared-types";

type Params = { page: number; pageSize: number; q?: string };

async function fetchTenants(params: Params): Promise<PaginatedTenants> {
  const res = await adminApi.get<PaginatedTenants>("/admin/tenants", {
    params: {
      page: params.page,
      pageSize: params.pageSize,
      ...(params.q ? { q: params.q } : {}),
    },
  });
  return res.data;
}

export function useTenants(params: Params) {
  return useQuery({
    queryKey: ["admin", "tenants", "list", params],
    queryFn: () => fetchTenants(params),
    staleTime: 10_000,
  });
}
