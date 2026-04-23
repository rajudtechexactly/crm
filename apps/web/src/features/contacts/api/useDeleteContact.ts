import { useMutation, useQueryClient } from "@tanstack/react-query";
import { api, ApiClientError } from "@/shared/api/client";

async function deleteContact(id: string): Promise<void> {
  await api.delete(`/contacts/${id}`);
}

export function useDeleteContact() {
  const qc = useQueryClient();
  return useMutation<void, ApiClientError, string>({
    mutationFn: deleteContact,
    onSuccess: (_, id) => {
      qc.removeQueries({ queryKey: ["contacts", "detail", id] });
      qc.invalidateQueries({ queryKey: ["contacts", "list"] });
    },
  });
}
