import { useQuery } from "@tanstack/react-query";
import type { SalesKpisResponse } from "@crm/shared-types";
import { api } from "@/shared/api/client";

interface Range {
  from?: string;
  to?: string;
}

async function fetchSalesKpis(range: Range): Promise<SalesKpisResponse> {
  const res = await api.get<SalesKpisResponse>("/analytics/sales-kpis", {
    params: range,
  });
  return res.data;
}

/// Story 14.1 — refetched every 60s so the dashboard tiles stay fresh
/// without hammering the API. Cards show a stale tint via `isFetching`
/// when a refetch is in flight.
export function useSalesKpis(range: Range) {
  return useQuery<SalesKpisResponse>({
    queryKey: ["analytics", "sales-kpis", range],
    queryFn: () => fetchSalesKpis(range),
    refetchInterval: 60_000,
    staleTime: 30_000,
  });
}
