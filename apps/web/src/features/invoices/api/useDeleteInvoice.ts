import { useMutation, useQueryClient } from "@tanstack/react-query";
import { api, ApiClientError } from "@/shared/api/client";

async function deleteInvoice(id: string): Promise<void> {
  await api.delete(`/invoices/${id}`);
}

export function useDeleteInvoice() {
  const qc = useQueryClient();
  return useMutation<void, ApiClientError, string>({
    mutationFn: deleteInvoice,
    onSuccess: (_, id) => {
      qc.removeQueries({ queryKey: ["invoices", "detail", id] });
      qc.invalidateQueries({ queryKey: ["invoices", "list"] });
    },
  });
}
