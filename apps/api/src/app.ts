import path from "node:path";
import express, { type Application } from "express";
import cors from "cors";
import helmet from "helmet";
import { config } from "./shared/config.js";
import { requestId } from "./shared/middleware/requestId.js";
import { accessLog } from "./shared/middleware/accessLog.js";
import { errorHandler } from "./shared/middleware/errorHandler.js";
import { notFoundHandler } from "./shared/middleware/notFoundHandler.js";
import { authRouter } from "./modules/auth/routes.js";
import { adminRouter } from "./modules/admin/routes.js";
import { usersRouter } from "./modules/users/routes.js";
import { tenantsRouter } from "./modules/tenants/routes.js";
import { leadsRouter } from "./modules/leads/routes.js";
import { contactsRouter } from "./modules/contacts/routes.js";
import { invoicesRouter } from "./modules/invoices/routes.js";
import { dealsRouter, dealStagesRouter } from "./modules/deals/routes.js";
import { invoicePaymentsRouter, paymentsRouter } from "./modules/payments/routes.js";
import { notificationsRouter } from "./modules/notifications/routes.js";
import { notificationPreferencesRouter } from "./modules/notification-preferences/routes.js";
import { auditRouter } from "./modules/audit/routes.js";
import { chatRouter } from "./modules/chat/routes.js";
import { analyticsRouter } from "./modules/analytics/routes.js";
import { handleStripeWebhook } from "./modules/payments/stripe/webhook.js";
import { asyncHandler } from "./shared/middleware/asyncHandler.js";
import { platformAuthRouter } from "./modules/platform/auth/routes.js";
import { platformTenantsRouter } from "./modules/platform/tenants/routes.js";
import { platformDlqRouter } from "./modules/platform/dlq/routes.js";

export function createApp(): Application {
  const app = express();

  app.set("trust proxy", 1);
  // requestId is mounted FIRST so even body-parser errors carry a correlation id.
  app.use(requestId);
  // accessLog hooks res.on('finish') — mounted right after requestId so it
  // covers every request (body-parser errors, 404s, the lot).
  app.use(accessLog);
  // CORP relaxed so the SPA can load logo images served from /uploads.
  app.use(helmet({ crossOriginResourcePolicy: { policy: "cross-origin" } }));
  // CORS allowlist — null Origin (curl, Postman, same-origin) passes through;
  // any Origin not in the allowlist gets cb(null, false) → no ACAO header →
  // browser blocks the response. Echoing the request Origin only when it
  // matches keeps `credentials: true` safe.
  app.use(
    cors({
      origin: (origin, cb) => {
        if (!origin) return cb(null, true);
        if (config.corsOrigins.includes(origin)) return cb(null, true);
        return cb(null, false);
      },
      credentials: true,
    }),
  );
  // Story 8.1+8.2 — Stripe webhook MUST receive the raw body bytes for HMAC
  // signature verification. Mount BEFORE express.json or constructEvent fails
  // on every request (json re-stringify changes the bytes).
  app.post(
    "/webhooks/stripe",
    express.raw({ type: "application/json" }),
    asyncHandler(handleStripeWebhook),
  );

  app.use(express.json({ limit: "1mb" }));

  app.use(
    config.uploadsPublicBase,
    express.static(path.resolve(config.uploadsDir), { maxAge: "1d" }),
  );

  app.get("/health", (_req, res) => {
    res.json({ success: true, data: { status: "ok" } });
  });

  app.use("/auth", authRouter);
  // Platform admin realm — separate JWT actor, mounted under /admin/* alongside
  // the existing tenant-scoped /admin/ping placeholder.
  app.use("/admin/auth", platformAuthRouter);
  app.use("/admin/tenants", platformTenantsRouter);
  app.use("/admin/dlq", platformDlqRouter);
  app.use("/admin", adminRouter);
  app.use("/users", usersRouter);
  app.use("/tenants", tenantsRouter);
  app.use("/leads", leadsRouter);
  app.use("/contacts", contactsRouter);
  // Payments mount UNDER /invoices for natural URLs (POST /invoices/:id/payments).
  // Mounted BEFORE invoicesRouter so the more-specific :id/payments path wins.
  app.use("/invoices", invoicePaymentsRouter);
  app.use("/invoices", invoicesRouter);
  app.use("/payments", paymentsRouter);
  app.use("/deals", dealsRouter);
  app.use("/deal-stages", dealStagesRouter);
  app.use("/notifications", notificationsRouter);
  app.use("/me/notification-preferences", notificationPreferencesRouter);
  app.use("/audit-log", auditRouter);
  app.use("/chat", chatRouter);
  app.use("/analytics", analyticsRouter);

  // Tail-mount: anything not matched above lands here as a JSON 404 envelope.
  app.use(notFoundHandler);
  app.use(errorHandler);
  return app;
}
