import { useMutation, useQueryClient } from "@tanstack/react-query";
import type { MemberDTO, UpdateMemberInput } from "@crm/shared-types";
import { api } from "@/shared/api/client";

export function useUpdateMember() {
  const qc = useQueryClient();
  return useMutation<MemberDTO, Error, { id: string; input: UpdateMemberInput }>({
    mutationFn: async ({ id, input }) => {
      const res = await api.patch<MemberDTO>(`/users/${id}`, input);
      return res.data;
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["team", "members"] });
    },
  });
}
