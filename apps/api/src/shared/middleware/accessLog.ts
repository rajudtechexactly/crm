import type { RequestHandler } from "express";
import { logger } from "../logger.js";

// One JSON line per HTTP request. Hooks `res.on('finish')` so the line is
// emitted exactly once after the response is sent — accurate `status` +
// `durationMs`. Skips `/health` to keep uptime-probe noise out of logs.
//
// Mounted right after `requestId` in app.ts so it covers EVERY request,
// including body-parser failures and 404s. Tenant/user are read from
// `req.context` (set by `requireAuth`) and are `null` for public routes.
export const accessLog: RequestHandler = (req, res, next) => {
  if (req.path === "/health") return next();

  const start = process.hrtime.bigint();

  res.on("finish", () => {
    // `req.route?.path` gives the templated path (`/:id`, not `/abc-123`),
    // which aggregates cleanly in any log explorer. `baseUrl` adds the parent
    // mount (`/invoices` + `/:id` = `/invoices/:id`). Falls back to the raw
    // path for unmatched requests (404).
    const route = req.route?.path
      ? `${req.baseUrl}${req.route.path}`
      : req.baseUrl + req.path;

    const durationMs = Number((process.hrtime.bigint() - start) / 1_000_000n);
    const tenantId = req.context?.tenantId ?? null;
    const userId = req.context?.userId ?? null;

    const status = res.statusCode;
    const level = status >= 500 ? "error" : status >= 400 ? "warn" : "info";

    logger[level](
      {
        requestId: req.requestId,
        method: req.method,
        route,
        status,
        durationMs,
        tenantId,
        userId,
      },
      "request",
    );
  });

  next();
};
