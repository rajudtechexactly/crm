import { useQuery } from "@tanstack/react-query";
import type { InviteInfo } from "@crm/shared-types";
import { api, ApiClientError } from "@/shared/api/client";

async function fetchInviteInfo(token: string): Promise<InviteInfo> {
  const res = await api.get<InviteInfo>("/auth/invite-info", {
    params: { token },
  });
  return res.data;
}

export function useInviteInfo(token: string | null) {
  return useQuery<InviteInfo, ApiClientError>({
    queryKey: ["auth", "invite-info", token],
    queryFn: () => fetchInviteInfo(token!),
    enabled: !!token,
    retry: false,
  });
}
