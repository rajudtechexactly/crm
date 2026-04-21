import { useQuery } from "@tanstack/react-query";
import { api, ApiClientError } from "@/shared/api/client";

type VerifyResult = { verified: boolean };

async function verify(token: string): Promise<VerifyResult> {
  const res = await api.get<VerifyResult>("/auth/verify", { params: { token } });
  return res.data;
}

export function useVerify(token: string | null) {
  return useQuery<VerifyResult, ApiClientError>({
    queryKey: ["auth", "verify", token],
    queryFn: () => verify(token!),
    enabled: !!token,
    retry: false,
  });
}
