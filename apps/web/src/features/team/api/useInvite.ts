import { useMutation } from "@tanstack/react-query";
import { api, ApiClientError } from "@/shared/api/client";
import type { InviteInput } from "../schema";

type InviteResult = { inviteId: string };

async function invite(input: InviteInput): Promise<InviteResult> {
  const res = await api.post<InviteResult>("/users/invite", input);
  return res.data;
}

export function useInvite() {
  return useMutation<InviteResult, ApiClientError, InviteInput>({
    mutationFn: invite,
  });
}
