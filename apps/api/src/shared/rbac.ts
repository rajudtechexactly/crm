import { hasRole, ROLE_RANK, type Role } from "@crm/shared-types";

export { hasRole, ROLE_RANK };
export type { Role };

export function isKnownRole(v: unknown): v is Role {
  return typeof v === "string" && v in ROLE_RANK;
}
