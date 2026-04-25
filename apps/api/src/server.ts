import { createApp } from "./app.js";
import { config } from "./shared/config.js";
import { logger } from "./shared/logger.js";
import { closeDb } from "./shared/db.js";
import { closeRawDb } from "./shared/db-escape.js";
import {
  startEmailWorker,
  stopEmailWorker,
} from "./shared/email/EmailWorker.js";
import {
  startSmsWorker,
  stopSmsWorker,
} from "./shared/sms/SmsWorker.js";
import {
  startOverdueScheduler,
  stopOverdueScheduler,
} from "./modules/invoices/overdue.js";
import { bootstrapPlatformAdmin } from "./modules/platform/bootstrap.js";

const app = createApp();

const server = app.listen(config.apiPort, () => {
  logger.info({ port: config.apiPort, env: config.env }, "API listening");
  startEmailWorker();
  startSmsWorker();
  startOverdueScheduler();
  bootstrapPlatformAdmin().catch((err) =>
    logger.error({ err }, "platform admin bootstrap failed"),
  );
});

function shutdown(signal: string): void {
  logger.info({ signal }, "Shutting down");
  stopEmailWorker();
  stopSmsWorker();
  stopOverdueScheduler();
  server.close(async () => {
    await closeDb();
    await closeRawDb();
    process.exit(0);
  });
}

process.on("SIGINT", () => shutdown("SIGINT"));
process.on("SIGTERM", () => shutdown("SIGTERM"));
