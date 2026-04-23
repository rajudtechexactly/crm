import { useMutation, useQueryClient } from "@tanstack/react-query";
import { api, ApiClientError } from "@/shared/api/client";

async function deleteLead(id: string): Promise<void> {
  await api.delete(`/leads/${id}`);
}

export function useDeleteLead() {
  const qc = useQueryClient();
  return useMutation<void, ApiClientError, string>({
    mutationFn: deleteLead,
    onSuccess: (_, id) => {
      qc.removeQueries({ queryKey: ["leads", "detail", id] });
      qc.invalidateQueries({ queryKey: ["leads", "list"] });
    },
  });
}
