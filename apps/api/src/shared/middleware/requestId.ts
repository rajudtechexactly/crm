import crypto from "node:crypto";
import type { RequestHandler } from "express";

declare module "express-serve-static-core" {
  interface Request {
    requestId: string;
  }
}

// Mounted FIRST in app.ts so even body-parser failures carry an id we can
// correlate with logs. Honors `X-Request-Id` from upstream (proxy/CDN) when
// present; otherwise mints a UUID. The id round-trips back on `X-Request-Id`
// so callers can include it in support tickets.
export const requestId: RequestHandler = (req, res, next) => {
  const incoming = req.header("x-request-id");
  const id = incoming && incoming.length <= 200 ? incoming : crypto.randomUUID();
  req.requestId = id;
  res.setHeader("x-request-id", id);
  next();
};
