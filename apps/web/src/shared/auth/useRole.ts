import { hasRole, type Role } from "@crm/shared-types";
import { useAuthStore } from "@/shared/auth/store";

export function useRole(min: Role): boolean {
  const role = useAuthStore((s) => s.user?.role);
  if (!role) return false;
  return hasRole(role as Role, min);
}

export function useCurrentRole(): Role | null {
  const role = useAuthStore((s) => s.user?.role);
  return (role as Role | undefined) ?? null;
}
