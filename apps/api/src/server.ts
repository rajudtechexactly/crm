import { createApp } from "./app.js";
import { config } from "./shared/config.js";
import { logger } from "./shared/logger.js";
import { closeDb } from "./shared/db.js";
import { closeRawDb } from "./shared/db-escape.js";
import {
  startEmailWorker,
  stopEmailWorker,
} from "./shared/email/EmailWorker.js";

const app = createApp();

const server = app.listen(config.apiPort, () => {
  logger.info({ port: config.apiPort, env: config.env }, "API listening");
  startEmailWorker();
});

function shutdown(signal: string): void {
  logger.info({ signal }, "Shutting down");
  stopEmailWorker();
  server.close(async () => {
    await closeDb();
    await closeRawDb();
    process.exit(0);
  });
}

process.on("SIGINT", () => shutdown("SIGINT"));
process.on("SIGTERM", () => shutdown("SIGTERM"));
