import { useQuery, keepPreviousData } from "@tanstack/react-query";
import type { AxiosResponse } from "axios";
import { api } from "@/shared/api/client";
import type { Contact, PageMeta } from "@crm/shared-types";

export type ContactsQuery = {
  page: number;
  limit: number;
  q?: string;
  leadId?: string;
  sort?: "createdAt" | "name";
  order?: "asc" | "desc";
  /// Story 10.2 — admin trash toggle.
  includeDeleted?: boolean;
};

export type ContactsResponse = { rows: Contact[]; meta: PageMeta };

async function fetchContacts(query: ContactsQuery): Promise<ContactsResponse> {
  const params: Record<string, string | number | boolean> = {
    page: query.page,
    limit: query.limit,
  };
  if (query.q) params.q = query.q;
  if (query.leadId) params.leadId = query.leadId;
  if (query.sort) params.sort = query.sort;
  if (query.order) params.order = query.order;
  if (query.includeDeleted) params.includeDeleted = "true";

  const res = (await api.get<Contact[]>("/contacts", {
    params,
  })) as AxiosResponse<Contact[]> & { meta?: Partial<PageMeta> };

  const meta: PageMeta = {
    page: res.meta?.page ?? query.page,
    limit: res.meta?.limit ?? query.limit,
    total: res.meta?.total ?? res.data.length,
  };
  return { rows: res.data, meta };
}

export function useContacts(query: ContactsQuery) {
  return useQuery<ContactsResponse>({
    queryKey: ["contacts", "list", query],
    queryFn: () => fetchContacts(query),
    placeholderData: keepPreviousData,
  });
}
