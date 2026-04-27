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
import { rabbitConnection } from "./shared/events/RabbitConnection.js";
import {
  startEventOutboxPoller,
  stopEventOutboxPoller,
} from "./shared/events/EventOutboxPoller.js";
import { auditEventConsumer } from "./modules/audit/event-consumer.js";

const app = createApp();

const server = app.listen(config.apiPort, () => {
  logger.info({ port: config.apiPort, env: config.env }, "API listening");
  startEmailWorker();
  startSmsWorker();
  startOverdueScheduler();
  // Story 11.1+11.2+11.3 — connect rabbit (async, non-blocking), then start
  // the outbox poller and consumers. Boot does NOT crash if the broker is
  // down: the poller observes !isReady() and skips ticks, rows accumulate as
  // PENDING and drain when rabbit comes back. Consumers re-attach via
  // rabbitConnection.onReady when the connection is established.
  rabbitConnection
    .connect()
    .then(() => auditEventConsumer.start())
    .catch((err) => logger.error({ err }, "rabbit boot failed"));
  startEventOutboxPoller();
  bootstrapPlatformAdmin().catch((err) =>
    logger.error({ err }, "platform admin bootstrap failed"),
  );
});

function shutdown(signal: string): void {
  logger.info({ signal }, "Shutting down");
  stopEmailWorker();
  stopSmsWorker();
  stopOverdueScheduler();
  stopEventOutboxPoller();
  void auditEventConsumer.stop();
  void rabbitConnection.close();
  server.close(async () => {
    await closeDb();
    await closeRawDb();
    process.exit(0);
  });
}

process.on("SIGINT", () => shutdown("SIGINT"));
process.on("SIGTERM", () => shutdown("SIGTERM"));
