import { AsyncLocalStorage } from "node:async_hooks";

export type TenantCtx = {
  tenantId: string;
  userId: string;
  role: string;
};

const als = new AsyncLocalStorage<TenantCtx>();

export function runInTenantContext<T>(ctx: TenantCtx, fn: () => T): T {
  return als.run(ctx, fn);
}

export function getTenantContext(): TenantCtx | null {
  return als.getStore() ?? null;
}
