/**
 * Raw, un-extended Prisma client — bypasses the tenant-scope auto-injection.
 *
 * Use only when the caller *must* operate cross-tenant or before a tenant
 * context exists:
 *   - Public-endpoint token lookups where the tenant is discovered FROM the
 *     token (accept-invite, reset-password, verify-email).
 *   - Platform admin surface (Story 5.x — tenants list, suspend, reactivate).
 *   - Test setup / fixtures that truncate or seed across tenants.
 *   - Background jobs / workers operating on multiple tenants (Phase 3+).
 *
 * Every import of this file should be paired with a comment explaining *why*
 * scoping is intentionally bypassed.
 */
import { PrismaClient } from "@crm/db";
import { config } from "./config.js";

let _raw: PrismaClient | null = null;

export function rawPrisma(): PrismaClient {
  if (_raw) return _raw;
  _raw = new PrismaClient({
    log: ["error"],
    datasources: { db: { url: config.databaseUrl } },
  });
  return _raw;
}

export async function closeRawDb(): Promise<void> {
  if (_raw) {
    await _raw.$disconnect();
    _raw = null;
  }
}
