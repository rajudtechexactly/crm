import type { ReactNode } from "react";
import type { Role } from "@crm/shared-types";
import { useRole } from "@/shared/auth/useRole";

type Props = {
  minRole: Role;
  fallback?: ReactNode;
  children: ReactNode;
};

export function RoleGate({ minRole, fallback = null, children }: Props) {
  const allowed = useRole(minRole);
  return <>{allowed ? children : fallback}</>;
}
