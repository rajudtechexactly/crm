import { useMutation, useQueryClient } from "@tanstack/react-query";
import { api, ApiClientError } from "@/shared/api/client";
import type { LeadImportResult } from "@crm/shared-types";

async function importLeads(file: File): Promise<LeadImportResult> {
  const fd = new FormData();
  fd.append("file", file);
  const res = await api.post<LeadImportResult>("/leads/import", fd, {
    headers: { "Content-Type": "multipart/form-data" },
  });
  return res.data;
}

export function useImportLeads() {
  const qc = useQueryClient();
  return useMutation<LeadImportResult, ApiClientError, File>({
    mutationFn: importLeads,
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["leads", "list"] });
    },
  });
}
