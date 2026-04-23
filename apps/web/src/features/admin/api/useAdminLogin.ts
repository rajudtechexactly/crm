import { useMutation } from "@tanstack/react-query";
import { adminApi } from "./adminClient";
import { useAdminAuthStore } from "../store/adminAuth";
import type { AdminLoginInput, AdminLoginResponse } from "@crm/shared-types";

async function loginAdmin(input: AdminLoginInput): Promise<AdminLoginResponse> {
  const res = await adminApi.post<AdminLoginResponse>("/admin/auth/login", input);
  return res.data;
}

export function useAdminLogin() {
  const setSession = useAdminAuthStore((s) => s.setSession);
  return useMutation({
    mutationFn: loginAdmin,
    onSuccess: (data) => {
      setSession(data.accessToken, data.admin);
    },
  });
}
