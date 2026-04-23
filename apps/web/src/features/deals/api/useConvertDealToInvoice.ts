import { useMutation, useQueryClient } from "@tanstack/react-query";
import { api, ApiClientError } from "@/shared/api/client";
import type { DealConvertToInvoiceResponse } from "@crm/shared-types";

async function convert(id: string): Promise<DealConvertToInvoiceResponse> {
  const res = await api.post<DealConvertToInvoiceResponse>(
    `/deals/${id}/convert-to-invoice`,
  );
  return res.data;
}

export function useConvertDealToInvoice() {
  const qc = useQueryClient();
  return useMutation<DealConvertToInvoiceResponse, ApiClientError, string>({
    mutationFn: convert,
    // The new draft invoice will appear at the top of the invoices list — bust
    // the list cache so a navigate-back shows it without a manual refresh.
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["invoices", "list"] });
    },
  });
}
