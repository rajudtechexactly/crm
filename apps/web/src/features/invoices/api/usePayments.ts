import { useQuery } from "@tanstack/react-query";
import { api } from "@/shared/api/client";
import type { PaymentDTO } from "@crm/shared-types";

async function fetchPayments(invoiceId: string): Promise<PaymentDTO[]> {
  const res = await api.get<PaymentDTO[]>(`/invoices/${invoiceId}/payments`);
  return res.data;
}

export function usePayments(invoiceId: string | undefined) {
  return useQuery({
    queryKey: ["payments", invoiceId],
    queryFn: () => fetchPayments(invoiceId!),
    enabled: !!invoiceId,
    staleTime: 30_000,
  });
}
