import type { RequestHandler } from "express";
import { verifyAccess } from "../jwt.js";
import { Errors } from "../errors.js";

declare module "express-serve-static-core" {
  interface Request {
    context?: {
      userId: string;
      tenantId: string;
      role: string;
    };
  }
}

export const requireAuth: RequestHandler = (req, _res, next) => {
  const hdr = req.headers.authorization;
  if (!hdr?.startsWith("Bearer ")) return next(Errors.unauthorized());
  const token = hdr.slice("Bearer ".length).trim();
  try {
    const payload = verifyAccess(token);
    req.context = {
      userId: payload.sub,
      tenantId: payload.tenantId,
      role: payload.role,
    };
    next();
  } catch {
    next(Errors.unauthorized("Invalid or expired access token"));
  }
};
