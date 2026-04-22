import { useMutation, useQueryClient } from "@tanstack/react-query";
import { api, ApiClientError } from "@/shared/api/client";
import type { Contact, ContactCreateInput } from "@crm/shared-types";

type Args = { input: ContactCreateInput; force?: boolean };

async function createContact({ input, force }: Args): Promise<Contact> {
  const params = force ? { force: "true" } : undefined;
  const res = await api.post<Contact>("/contacts", input, { params });
  return res.data;
}

export function useCreateContact() {
  const qc = useQueryClient();
  return useMutation<Contact, ApiClientError, Args>({
    mutationFn: createContact,
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["contacts", "list"] });
    },
  });
}
