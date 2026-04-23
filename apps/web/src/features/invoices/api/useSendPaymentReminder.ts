import { useMutation } from "@tanstack/react-query";
import { api, ApiClientError } from "@/shared/api/client";

type Result = { queued: true };

async function sendReminder(invoiceId: string): Promise<Result> {
  const res = await api.post<Result>(`/invoices/${invoiceId}/payment-reminder`);
  return res.data;
}

export function useSendPaymentReminder() {
  return useMutation<Result, ApiClientError, string>({
    mutationFn: sendReminder,
    // No cache invalidation — nothing changes on the invoice; the email lands
    // asynchronously through the outbox worker.
  });
}
