import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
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

function mountApi(router: express.Router): void {
  router.get("/health", (_req, res) => {
    res.json({ success: true, data: { status: "ok" } });
  });

  router.use("/auth", authRouter);
  router.use("/admin/auth", platformAuthRouter);
  router.use("/admin/tenants", platformTenantsRouter);
  router.use("/admin/dlq", platformDlqRouter);
  router.use("/admin", adminRouter);
  router.use("/users", usersRouter);
  router.use("/tenants", tenantsRouter);
  router.use("/leads", leadsRouter);
  router.use("/contacts", contactsRouter);
  router.use("/invoices", invoicePaymentsRouter);
  router.use("/invoices", invoicesRouter);
  router.use("/payments", paymentsRouter);
  router.use("/deals", dealsRouter);
  router.use("/deal-stages", dealStagesRouter);
  router.use("/notifications", notificationsRouter);
  router.use("/me/notification-preferences", notificationPreferencesRouter);
  router.use("/audit-log", auditRouter);
  router.use("/chat", chatRouter);
  router.use("/analytics", analyticsRouter);
}

export function createApp(): Application {
  const app = express();
  const here = path.dirname(fileURLToPath(import.meta.url));
  const webDistDir = path.resolve(here, "../../web/dist");
  const webIndexFile = path.join(webDistDir, "index.html");
  const hasWebBuild = fs.existsSync(webIndexFile);

  app.set("trust proxy", 1);
  app.use(requestId);
  app.use(accessLog);
  app.use(helmet({ crossOriginResourcePolicy: { policy: "cross-origin" } }));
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

  const apiRouter = express.Router();
  mountApi(apiRouter);

  app.use("/api", apiRouter);
  app.use(apiRouter);
  app.get("/health", (_req, res) => {
    res.json({ success: true, data: { status: "ok" } });
  });

  if (hasWebBuild) {
    app.use(
      express.static(webDistDir, {
        index: false,
        maxAge: config.env === "production" ? "1h" : 0,
      }),
    );
    app.get("*", (req, res, next) => {
      if (req.path.startsWith("/api") || req.path.startsWith("/webhooks")) {
        return next();
      }
      res.sendFile(webIndexFile);
    });
  }

  app.use(notFoundHandler);
  app.use(errorHandler);
  return app;
}
