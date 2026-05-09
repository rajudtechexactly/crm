import { useMutation, useQueryClient } from "@tanstack/react-query";
import type { MemberDTO } from "@crm/shared-types";
import { api } from "@/shared/api/client";

export function useRestoreMember() {
  const qc = useQueryClient();
  return useMutation<MemberDTO, Error, { id: string }>({
    mutationFn: async ({ id }) => {
      const res = await api.post<MemberDTO>(`/users/${id}/restore`, {});
      return res.data;
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["team", "members"] });
    },
  });
}
