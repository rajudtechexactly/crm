import { useQuery } from "@tanstack/react-query";
import type { AuditActor } from "@crm/shared-types";
import { api } from "@/shared/api/client";

async function fetchActors(): Promise<AuditActor[]> {
  const res = await api.get<AuditActor[]>("/audit-log/users");
  return res.data;
}

export function useAuditActors() {
  return useQuery<AuditActor[]>({
    queryKey: ["audit-log", "actors"],
    queryFn: fetchActors,
    staleTime: 60_000,
  });
}
