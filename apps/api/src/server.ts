import { createApp } from "./app.js";
import { config } from "./shared/config.js";
import { logger } from "./shared/logger.js";
import { closeDb } from "./shared/db.js";

const app = createApp();

const server = app.listen(config.apiPort, () => {
  logger.info({ port: config.apiPort, env: config.env }, "API listening");
});

function shutdown(signal: string): void {
  logger.info({ signal }, "Shutting down");
  server.close(async () => {
    await closeDb();
    process.exit(0);
  });
}

process.on("SIGINT", () => shutdown("SIGINT"));
process.on("SIGTERM", () => shutdown("SIGTERM"));
