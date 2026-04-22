import { useMutation, useQueryClient } from "@tanstack/react-query";
import { api, ApiClientError } from "@/shared/api/client";
import type { Invoice, InvoiceCreateInput } from "@crm/shared-types";

async function createInvoice(input: InvoiceCreateInput): Promise<Invoice> {
  const res = await api.post<Invoice>("/invoices", input);
  return res.data;
}

export function useCreateInvoice() {
  const qc = useQueryClient();
  return useMutation<Invoice, ApiClientError, InvoiceCreateInput>({
    mutationFn: createInvoice,
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["invoices", "list"] });
    },
  });
}
