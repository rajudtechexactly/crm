import jwt, { type SignOptions } from "jsonwebtoken";
import { config } from "./config.js";

// Two realms share the same JWT secret + Bearer header — `actor` discriminates.
// Tenant tokens carry tenant scope; platform tokens carry only the admin id.
// Middleware refuses to mix them.
export type TenantAccessPayload = {
  actor: "tenant";
  sub: string;
  tenantId: string;
  role: string;
};

export type PlatformAccessPayload = {
  actor: "platform";
  sub: string;
};

export type AccessPayload = TenantAccessPayload | PlatformAccessPayload;

// Back-compat: existing callers pass `{ sub, tenantId, role }` without `actor`.
export type SignAccessInput = Omit<TenantAccessPayload, "actor">;

export function signAccess(payload: SignAccessInput): string {
  const opts: SignOptions = {
    expiresIn: config.jwt.accessTtl as SignOptions["expiresIn"],
  };
  return jwt.sign({ ...payload, actor: "tenant" satisfies "tenant" }, config.jwt.accessSecret, opts);
}

export function signAdminAccess(adminId: string): string {
  const opts: SignOptions = {
    expiresIn: config.jwt.accessTtl as SignOptions["expiresIn"],
  };
  return jwt.sign({ sub: adminId, actor: "platform" satisfies "platform" }, config.jwt.accessSecret, opts);
}

export function verifyAccess(token: string): AccessPayload {
  const decoded = jwt.verify(token, config.jwt.accessSecret) as Record<string, unknown>;
  // Legacy tokens (issued before Story 5.1) lack `actor` — treat them as tenant.
  const actor = decoded.actor === "platform" ? "platform" : "tenant";
  if (actor === "platform") {
    return { actor: "platform", sub: String(decoded.sub) };
  }
  return {
    actor: "tenant",
    sub: String(decoded.sub),
    tenantId: String(decoded.tenantId),
    role: String(decoded.role),
  };
}
