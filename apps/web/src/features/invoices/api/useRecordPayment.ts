import { useMutation, useQueryClient } from "@tanstack/react-query";
import { api, ApiClientError } from "@/shared/api/client";
import type { PaymentDTO, PaymentRecordInput } from "@crm/shared-types";

type Result = {
  payment: PaymentDTO;
  invoiceStatus: string;
  alreadyApplied: boolean;
};

async function record(input: {
  invoiceId: string;
  body: PaymentRecordInput;
}): Promise<Result> {
  const res = await api.post<Result>(
    `/invoices/${input.invoiceId}/payments`,
    input.body,
  );
  return res.data;
}

export function useRecordPayment(invoiceId: string) {
  const qc = useQueryClient();
  return useMutation<Result, ApiClientError, PaymentRecordInput>({
    mutationFn: (body) => record({ invoiceId, body }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["payments", invoiceId] });
      qc.invalidateQueries({ queryKey: ["invoices", "detail", invoiceId] });
      qc.invalidateQueries({ queryKey: ["invoices", "list"] });
    },
  });
}
