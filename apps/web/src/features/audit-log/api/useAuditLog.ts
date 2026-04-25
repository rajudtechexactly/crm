import { useQuery } from "@tanstack/react-query";
import type {
  AuditEntity,
  AuditLogEntry,
} from "@crm/shared-types";
import { api } from "@/shared/api/client";

export type AuditFilters = {
  actorUserId?: string;
  entityType?: AuditEntity;
  page: number;
  limit: number;
};

type Result = {
  rows: AuditLogEntry[];
  meta: { page: number; limit: number; total: number };
};

async function fetchAuditLog(filters: AuditFilters): Promise<Result> {
  const params: Record<string, string | number> = {
    page: filters.page,
    limit: filters.limit,
  };
  if (filters.actorUserId) params.actorUserId = filters.actorUserId;
  if (filters.entityType) params.entityType = filters.entityType;
  const res = await api.get<AuditLogEntry[]>("/audit-log", { params });
  // Paged envelope — `meta` lives on the AxiosResponse alongside `data`.
  const meta = (res as unknown as { meta: Result["meta"] }).meta;
  return { rows: res.data, meta };
}

export function useAuditLog(filters: AuditFilters) {
  return useQuery<Result>({
    queryKey: ["audit-log", filters],
    queryFn: () => fetchAuditLog(filters),
  });
}
