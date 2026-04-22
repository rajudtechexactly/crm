import { useMutation, useQueryClient } from "@tanstack/react-query";
import { api, ApiClientError } from "@/shared/api/client";
import type { Contact, ContactUpdateInput } from "@crm/shared-types";

type Args = { id: string; input: ContactUpdateInput };

async function updateContact({ id, input }: Args): Promise<Contact> {
  const res = await api.patch<Contact>(`/contacts/${id}`, input);
  return res.data;
}

export function useUpdateContact() {
  const qc = useQueryClient();
  return useMutation<Contact, ApiClientError, Args>({
    mutationFn: updateContact,
    onSuccess: (data) => {
      qc.setQueryData(["contacts", "detail", data.id], data);
      qc.invalidateQueries({ queryKey: ["contacts", "list"] });
    },
  });
}
