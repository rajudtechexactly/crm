import { useMutation, useQueryClient } from "@tanstack/react-query";
import { api, ApiClientError } from "@/shared/api/client";
import type { Invoice } from "@crm/shared-types";

async function cancelInvoice(id: string): Promise<Invoice> {
  const res = await api.post<Invoice>(`/invoices/${id}/cancel`);
  return res.data;
}

export function useCancelInvoice() {
  const qc = useQueryClient();
  return useMutation<Invoice, ApiClientError, string>({
    mutationFn: cancelInvoice,
    onSuccess: (data) => {
      qc.setQueryData(["invoices", "detail", data.id], data);
      qc.invalidateQueries({ queryKey: ["invoices", "list"] });
    },
  });
}
