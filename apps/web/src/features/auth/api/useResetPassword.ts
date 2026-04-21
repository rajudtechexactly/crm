import { useMutation } from "@tanstack/react-query";
import { api, ApiClientError } from "@/shared/api/client";
import type { ResetPasswordInput } from "../schema";

async function resetPassword(input: ResetPasswordInput): Promise<void> {
  await api.post("/auth/reset-password", input);
}

export function useResetPassword() {
  return useMutation<void, ApiClientError, ResetPasswordInput>({
    mutationFn: resetPassword,
  });
}
