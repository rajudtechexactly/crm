import { useMutation } from "@tanstack/react-query";
import { api, ApiClientError } from "@/shared/api/client";
import type { ForgotPasswordInput } from "../schema";

async function forgotPassword(input: ForgotPasswordInput): Promise<void> {
  await api.post("/auth/forgot-password", input);
}

export function useForgotPassword() {
  return useMutation<void, ApiClientError, ForgotPasswordInput>({
    mutationFn: forgotPassword,
  });
}
