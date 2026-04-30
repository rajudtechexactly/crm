import { useQuery } from "@tanstack/react-query";
import { api } from "@/shared/api/client";
import type { MemberDTO } from "@crm/shared-types";

interface Opts {
  /** ADMIN+ only — also fetch soft-deleted members for the "Removed" tab. */
  includeDeleted?: boolean;
}

async function fetchMembers(includeDeleted: boolean): Promise<MemberDTO[]> {
  const res = await api.get<MemberDTO[]>("/users", {
    params: includeDeleted ? { includeDeleted: "1" } : {},
  });
  return res.data;
}

export function useMembers(opts: Opts = {}) {
  const includeDeleted = !!opts.includeDeleted;
  return useQuery<MemberDTO[]>({
    queryKey: ["team", "members", { includeDeleted }],
    queryFn: () => fetchMembers(includeDeleted),
    staleTime: 30_000,
  });
}
