import express, { type Application } from "express";
import cors from "cors";
import helmet from "helmet";
import { config } from "./shared/config.js";
import { errorHandler } from "./shared/middleware/errorHandler.js";
import { authRouter } from "./modules/auth/routes.js";
import { adminRouter } from "./modules/admin/routes.js";
import { usersRouter } from "./modules/users/routes.js";

export function createApp(): Application {
  const app = express();

  app.set("trust proxy", 1);
  app.use(helmet());
  app.use(cors({ origin: config.corsOrigin, credentials: true }));
  app.use(express.json({ limit: "1mb" }));

  app.get("/health", (_req, res) => {
    res.json({ success: true, data: { status: "ok" } });
  });

  app.use("/auth", authRouter);
  app.use("/admin", adminRouter);
  app.use("/users", usersRouter);

  app.use(errorHandler);
  return app;
}
