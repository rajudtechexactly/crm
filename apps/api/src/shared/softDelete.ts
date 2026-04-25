import { AsyncLocalStorage } from "node:async_hooks";

// Story 10.2 — opt-in scope for "include soft-deleted rows in this read".
// The Prisma extension in shared/db.ts checks `isIncludeDeleted()` for each
// query on a soft-deletable model and skips the auto `deletedAt: null` filter
// when the flag is set. Wrap the trash-view list/detail calls in
// `runIncludeDeleted` so deleted rows surface; everything else stays clean by
// default.
//
// Separate ALS from `tenantContext` on purpose: tenant context is auth identity
// and must always be present; this is a per-request optional flag and mixing
// the two would invite confusion.

const includeDeletedStorage = new AsyncLocalStorage<true>();

export function runIncludeDeleted<T>(fn: () => Promise<T>): Promise<T> {
  return includeDeletedStorage.run(true, fn);
}

export function isIncludeDeleted(): boolean {
  return includeDeletedStorage.getStore() === true;
}

/// Tolerant check for the `?includeDeleted=true` URL flag. Some controllers
/// receive `req.query.includeDeleted` as a raw URL string; others receive the
/// already-Zod-coerced boolean (when the route has a list-query validator
/// that includes the flag). One helper covers both shapes so each controller
/// doesn't need to know.
export function isIncludeDeletedFlag(value: unknown): boolean {
  if (value === true) return true;
  if (typeof value === "string") {
    const v = value.toLowerCase();
    return v === "true" || v === "1" || v === "yes" || v === "on";
  }
  return false;
}
