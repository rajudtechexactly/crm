import { useMutation, useQueryClient } from "@tanstack/react-query";
import { api, ApiClientError } from "@/shared/api/client";
import type { Invoice, InvoiceUpdateInput } from "@crm/shared-types";

type Args = { id: string; input: InvoiceUpdateInput };

async function updateInvoice({ id, input }: Args): Promise<Invoice> {
  const res = await api.patch<Invoice>(`/invoices/${id}`, input);
  return res.data;
}

export function useUpdateInvoice() {
  const qc = useQueryClient();
  return useMutation<Invoice, ApiClientError, Args>({
    mutationFn: updateInvoice,
    onSuccess: (data) => {
      qc.setQueryData(["invoices", "detail", data.id], data);
      qc.invalidateQueries({ queryKey: ["invoices", "list"] });
    },
  });
}
