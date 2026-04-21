import type { RequestHandler } from "express";
import { Errors } from "../errors.js";
import { hasRole, isKnownRole, type Role } from "../rbac.js";

export function requireRole(min: Role): RequestHandler {
  return (req, _res, next) => {
    const role = req.context?.role;
    if (!isKnownRole(role) || !hasRole(role, min)) {
      return next(
        Errors.forbidden(`Requires role ${min} or higher`),
      );
    }
    next();
  };
}
