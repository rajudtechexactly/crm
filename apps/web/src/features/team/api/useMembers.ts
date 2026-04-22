import { useQuery } from "@tanstack/react-query";
import { api } from "@/shared/api/client";
import type { MemberDTO } from "@crm/shared-types";

async function fetchMembers(): Promise<MemberDTO[]> {
  const res = await api.get<MemberDTO[]>("/users");
  return res.data;
}

export function useMembers() {
  return useQuery<MemberDTO[]>({
    queryKey: ["team", "members"],
    queryFn: fetchMembers,
    staleTime: 30_000,
  });
}
