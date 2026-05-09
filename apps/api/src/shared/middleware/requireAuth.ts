import type { RequestHandler } from "express";
import { verifyAccess } from "../jwt.js";
import { AppError, Errors } from "../errors.js";
import { rawPrisma } from "../db-escape.js";

declare module "express-serve-static-core" {
  interface Request {
    context?: {
      userId: string;
      tenantId: string;
      role: string;
    };
    platformAdmin?: {
      id: string;
    };
  }
}

// Story 15.1 — soft-deleted users hold valid JWTs until expiry. We block
// them at every protected request with a single indexed lookup, cached for
// 60s per userId (LRU-ish — the cache lives at module scope and is wiped
// on user soft-delete via `invalidateAuthCache`).
type CacheEntry = { until: number; deletedAt: Date | null };
const authCache = new Map<string, CacheEntry>();
const CACHE_TTL_MS = 60_000;
const CACHE_MAX = 5_000;

export function invalidateAuthCache(userId: string): void {
  authCache.delete(userId);
}

async function isUserDeactivated(userId: string): Promise<boolean> {
  const now = Date.now();
  const cached = authCache.get(userId);
  if (cached && cached.until > now) {
    return cached.deletedAt !== null;
  }
  const row = await rawPrisma().user.findUnique({
    where: { id: userId },
    select: { deletedAt: true },
  });
  // If the row is gone entirely (hard-delete — shouldn't happen), treat as
  // deactivated to be safe.
  const deletedAt = row?.deletedAt ?? new Date(0);
  if (authCache.size >= CACHE_MAX) {
    // Evict oldest by deletion order (insertion order in Map iteration).
    const first = authCache.keys().next().value;
    if (first) authCache.delete(first);
  }
  authCache.set(userId, {
    until: now + CACHE_TTL_MS,
    deletedAt: row?.deletedAt ?? null,
  });
  return deletedAt !== null && row !== null && row.deletedAt !== null;
}

export const requireAuth: RequestHandler = async (req, _res, next) => {
  const hdr = req.headers.authorization;
  if (!hdr?.startsWith("Bearer ")) return next(Errors.unauthorized());
  const token = hdr.slice("Bearer ".length).trim();
  try {
    const payload = verifyAccess(token);
    if (payload.actor === "platform") {
      // Platform tokens never enter tenant-scoped routes — controllers behind
      // requireAuth always read req.context.tenantId. Reject explicitly so we
      // don't end up running a tenant query with an undefined tenantId.
      return next(Errors.forbidden("Tenant route — use a tenant token"));
    }
    const deactivated = await isUserDeactivated(payload.sub);
    if (deactivated) {
      return next(
        new AppError(
          "USER_DEACTIVATED",
          401,
          "Your account has been removed from this workspace.",
        ),
      );
    }
    req.context = {
      userId: payload.sub,
      tenantId: payload.tenantId,
      role: payload.role,
    };
    next();
  } catch (err) {
    if (err instanceof AppError) return next(err);
    next(Errors.unauthorized("Invalid or expired access token"));
  }
};
