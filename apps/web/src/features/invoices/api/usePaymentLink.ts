import { useMutation } from "@tanstack/react-query";
import { api, ApiClientError } from "@/shared/api/client";
import type { PaymentLinkResponse } from "@crm/shared-types";

async function generate(invoiceId: string): Promise<PaymentLinkResponse> {
  const res = await api.post<PaymentLinkResponse>(
    `/invoices/${invoiceId}/payment-link`,
  );
  return res.data;
}

export function usePaymentLink() {
  return useMutation<PaymentLinkResponse, ApiClientError, string>({
    mutationFn: generate,
  });
}
