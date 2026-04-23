import { useMutation } from "@tanstack/react-query";
import { api, ApiClientError } from "@/shared/api/client";
import type { ProfileUpdateInput, Role } from "@crm/shared-types";
import { useAuthStore } from "@/shared/auth/store";

type UpdatedProfile = {
  id: string;
  email: string;
  name: string | null;
  role: Role;
};

async function updateProfile(input: ProfileUpdateInput): Promise<UpdatedProfile> {
  const res = await api.patch<UpdatedProfile>("/users/me", input);
  return res.data;
}

export function useUpdateProfile() {
  return useMutation<UpdatedProfile, ApiClientError, ProfileUpdateInput>({
    mutationFn: updateProfile,
    onSuccess: (data) => {
      // Mirror the new name into the auth store so the dashboard, sidebar, and
      // topbar pick it up without a page reload.
      useAuthStore.getState().patchUser({ name: data.name });
    },
  });
}
