import { useMutation, useQueryClient } from "@tanstack/react-query";
import type { Contact } from "@crm/shared-types";
import { api, ApiClientError } from "@/shared/api/client";

async function restoreContact(id: string): Promise<Contact> {
  const res = await api.post<Contact>(`/contacts/${id}/restore`);
  return res.data;
}

export function useRestoreContact() {
  const qc = useQueryClient();
  return useMutation<Contact, ApiClientError, string>({
    mutationFn: restoreContact,
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["contacts", "list"] });
    },
  });
}
