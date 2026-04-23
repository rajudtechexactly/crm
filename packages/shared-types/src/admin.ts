import { z } from "zod";
import type { Role } from "./auth.js";

export const adminLoginSchema = z.object({
  email: z.string().trim().toLowerCase().email("Invalid email"),
  password: z.string().min(1, "Password is required"),
});

export type AdminLoginInput = z.infer<typeof adminLoginSchema>;

export type PlatformAdminMe = {
  id: string;
  email: string;
  name: string | null;
};

export type AdminLoginResponse = {
  accessToken: string;
  admin: PlatformAdminMe;
};

export type TenantListItem = {
  id: string;
  name: string;
  gstin: string | null;
  userCount: number;
  /// `null` when the tenant has no invoices and no leads yet.
  lastActivityAt: string | null;
  suspendedAt: string | null;
  createdAt: string;
};

export type TenantUserSummary = {
  id: string;
  email: string;
  name: string | null;
  role: Role;
  isVerified: boolean;
  createdAt: string;
};

export type TenantDetail = TenantListItem & {
  address: string | null;
  logoUrl: string | null;
  invoiceCount: number;
  leadCount: number;
  users: TenantUserSummary[];
};

export type PaginatedTenants = {
  items: TenantListItem[];
  page: number;
  pageSize: number;
  total: number;
};

export const tenantListQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
  q: z.string().trim().max(100).optional(),
});

export type TenantListQuery = z.infer<typeof tenantListQuerySchema>;
