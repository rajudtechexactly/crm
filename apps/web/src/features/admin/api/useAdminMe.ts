import { useQuery } from "@tanstack/react-query";
import { adminApi } from "./adminClient";
import { useAdminAuthStore } from "../store/adminAuth";
import type { PlatformAdminMe } from "@crm/shared-types";

async function fetchMe(): Promise<PlatformAdminMe> {
  const res = await adminApi.get<{ admin: PlatformAdminMe }>("/admin/auth/me");
  return res.data.admin;
}

export function useAdminMe() {
  const token = useAdminAuthStore((s) => s.accessToken);
  return useQuery({
    queryKey: ["admin", "me"],
    queryFn: fetchMe,
    enabled: !!token,
    retry: false,
    staleTime: 30_000,
  });
}
