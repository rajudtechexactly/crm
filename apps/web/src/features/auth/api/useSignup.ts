import { useMutation } from "@tanstack/react-query";
import { api, ApiClientError } from "@/shared/api/client";
import type { SignupInput, SignupResponse } from "../schema";

async function signup(input: SignupInput): Promise<SignupResponse> {
  const res = await api.post<SignupResponse>("/auth/signup", input);
  return res.data;
}

export function useSignup() {
  return useMutation<SignupResponse, ApiClientError, SignupInput>({
    mutationFn: signup,
  });
}
