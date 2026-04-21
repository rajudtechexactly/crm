import { useMutation } from "@tanstack/react-query";
import type { LoginInput, LoginResponse } from "@crm/shared-types";
import { api, ApiClientError } from "@/shared/api/client";
import { useAuthStore } from "@/shared/auth/store";

export type LoginVars = LoginInput & { remember: boolean };

async function login(input: LoginInput): Promise<LoginResponse> {
  const res = await api.post<LoginResponse>("/auth/login", input);
  return res.data;
}

export function useLogin() {
  const setSession = useAuthStore((s) => s.setSession);
  return useMutation<LoginResponse, ApiClientError, LoginVars>({
    mutationFn: ({ remember: _r, ...input }) => login(input),
    onSuccess: (data, vars) => setSession(data.accessToken, data.user, vars.remember),
  });
}
