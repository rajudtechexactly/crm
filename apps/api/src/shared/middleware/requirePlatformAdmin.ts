import type { RequestHandler } from "express";
import { rawPrisma } from "../db-escape.js";
import { verifyAccess } from "../jwt.js";
import { AppError, Errors } from "../errors.js";

export const requirePlatformAdmin: RequestHandler = async (req, _res, next) => {
  const hdr = req.headers.authorization;
  if (!hdr?.startsWith("Bearer ")) return next(Errors.unauthorized());
  const token = hdr.slice("Bearer ".length).trim();

  let payload;
  try {
    payload = verifyAccess(token);
  } catch {
    return next(Errors.unauthorized("Invalid or expired access token"));
  }
  if (payload.actor !== "platform") {
    return next(
      new AppError(
        "PLATFORM_ADMIN_REQUIRED",
        403,
        "Platform admin access required",
      ),
    );
  }

  // rawPrisma — platform_admins is cross-tenant by design (no tenant_id col).
  const admin = await rawPrisma().platformAdmin.findUnique({
    where: { id: payload.sub },
    select: { id: true, isActive: true },
  });
  if (!admin) return next(Errors.unauthorized("Admin no longer exists"));
  if (!admin.isActive) {
    return next(
      new AppError("ADMIN_DEACTIVATED", 403, "Admin account is deactivated"),
    );
  }

  req.platformAdmin = { id: admin.id };
  next();
};
