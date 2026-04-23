import path from "node:path";
import express, { type Application } from "express";
import cors from "cors";
import helmet from "helmet";
import { config } from "./shared/config.js";
import { errorHandler } from "./shared/middleware/errorHandler.js";
import { authRouter } from "./modules/auth/routes.js";
import { adminRouter } from "./modules/admin/routes.js";
import { usersRouter } from "./modules/users/routes.js";
import { tenantsRouter } from "./modules/tenants/routes.js";
import { leadsRouter } from "./modules/leads/routes.js";
import { contactsRouter } from "./modules/contacts/routes.js";
import { invoicesRouter } from "./modules/invoices/routes.js";
import { platformAuthRouter } from "./modules/platform/auth/routes.js";
import { platformTenantsRouter } from "./modules/platform/tenants/routes.js";

export function createApp(): Application {
  const app = express();

  app.set("trust proxy", 1);
  // CORP relaxed so the SPA can load logo images served from /uploads.
  app.use(helmet({ crossOriginResourcePolicy: { policy: "cross-origin" } }));
  app.use(cors({ origin: config.corsOrigin, credentials: true }));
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
  app.use("/admin", adminRouter);
  app.use("/users", usersRouter);
  app.use("/tenants", tenantsRouter);
  app.use("/leads", leadsRouter);
  app.use("/contacts", contactsRouter);
  app.use("/invoices", invoicesRouter);

  app.use(errorHandler);
  return app;
}
