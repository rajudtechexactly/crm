import { useQuery, keepPreviousData } from "@tanstack/react-query";
import type { AxiosResponse } from "axios";
import { api } from "@/shared/api/client";
import type { LeadListItem, LeadStatus, PageMeta } from "@crm/shared-types";

export type LeadsQuery = {
  page: number;
  limit: number;
  q?: string;
  status?: LeadStatus;
  assigneeId?: string | "me" | "unassigned";
  mine?: boolean;
  sort?: "createdAt" | "name" | "status";
  order?: "asc" | "desc";
  /// Story 10.2 — pass through the trash toggle. Server returns 403 if a
  /// MEMBER caller tries this, so the UI gates the toggle on role too.
  includeDeleted?: boolean;
};

export type LeadsResponse = { rows: LeadListItem[]; meta: PageMeta };

async function fetchLeads(query: LeadsQuery): Promise<LeadsResponse> {
  const params: Record<string, string | number | boolean> = {
    page: query.page,
    limit: query.limit,
  };
  if (query.q) params.q = query.q;
  if (query.status) params.status = query.status;
  if (query.assigneeId) params.assigneeId = query.assigneeId;
  if (query.mine) params.mine = "true";
  if (query.sort) params.sort = query.sort;
  if (query.order) params.order = query.order;
  if (query.includeDeleted) params.includeDeleted = "true";

  const res = (await api.get<LeadListItem[]>("/leads", {
    params,
  })) as AxiosResponse<LeadListItem[]> & { meta?: Partial<PageMeta> };

  const meta: PageMeta = {
    page: res.meta?.page ?? query.page,
    limit: res.meta?.limit ?? query.limit,
    total: res.meta?.total ?? res.data.length,
  };
  return { rows: res.data, meta };
}

export function useLeads(query: LeadsQuery) {
  return useQuery<LeadsResponse>({
    queryKey: ["leads", "list", query],
    queryFn: () => fetchLeads(query),
    placeholderData: keepPreviousData,
  });
}
