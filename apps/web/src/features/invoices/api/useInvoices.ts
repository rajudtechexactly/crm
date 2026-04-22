import { useQuery, keepPreviousData } from "@tanstack/react-query";
import type { AxiosResponse } from "axios";
import { api } from "@/shared/api/client";
import type { Invoice, InvoiceStatus, PageMeta } from "@crm/shared-types";

export type InvoicesQuery = {
  page: number;
  limit: number;
  q?: string;
  status?: InvoiceStatus;
  contactId?: string;
  sort?: "issueDate" | "number" | "totalCents";
  order?: "asc" | "desc";
};

export type InvoicesResponse = { rows: Invoice[]; meta: PageMeta };

async function fetchInvoices(query: InvoicesQuery): Promise<InvoicesResponse> {
  const params: Record<string, string | number | boolean> = {
    page: query.page,
    limit: query.limit,
  };
  if (query.q) params.q = query.q;
  if (query.status) params.status = query.status;
  if (query.contactId) params.contactId = query.contactId;
  if (query.sort) params.sort = query.sort;
  if (query.order) params.order = query.order;

  const res = (await api.get<Invoice[]>("/invoices", {
    params,
  })) as AxiosResponse<Invoice[]> & { meta?: Partial<PageMeta> };

  const meta: PageMeta = {
    page: res.meta?.page ?? query.page,
    limit: res.meta?.limit ?? query.limit,
    total: res.meta?.total ?? res.data.length,
  };
  return { rows: res.data, meta };
}

export function useInvoices(query: InvoicesQuery) {
  return useQuery<InvoicesResponse>({
    queryKey: ["invoices", "list", query],
    queryFn: () => fetchInvoices(query),
    placeholderData: keepPreviousData,
  });
}
