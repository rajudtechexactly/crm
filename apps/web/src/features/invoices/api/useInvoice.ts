import { useQuery } from "@tanstack/react-query";
import { api } from "@/shared/api/client";
import type { Invoice } from "@crm/shared-types";

async function fetchInvoice(id: string): Promise<Invoice> {
  const res = await api.get<Invoice>(`/invoices/${id}`);
  return res.data;
}

export function useInvoice(id: string | null) {
  return useQuery<Invoice>({
    queryKey: ["invoices", "detail", id],
    queryFn: () => fetchInvoice(id!),
    enabled: !!id,
  });
}
