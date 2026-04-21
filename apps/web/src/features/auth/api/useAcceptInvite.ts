import { useMutation } from "@tanstack/react-query";
import type { AcceptInviteInput, LoginResponse } from "@crm/shared-types";
import { api, ApiClientError } from "@/shared/api/client";
import { useAuthStore } from "@/shared/auth/store";

async function acceptInvite(input: AcceptInviteInput): Promise<LoginResponse> {
  const res = await api.post<LoginResponse>("/auth/accept-invite", input);
  return res.data;
}

type Vars = AcceptInviteInput & { remember: boolean };

export function useAcceptInvite() {
  const setSession = useAuthStore((s) => s.setSession);
  return useMutation<LoginResponse, ApiClientError, Vars>({
    mutationFn: ({ remember: _r, ...input }) => acceptInvite(input),
    onSuccess: (data, vars) =>
      setSession(data.accessToken, data.user, vars.remember),
  });
}
