import { createServer } from "node:http";
import { createApp } from "./app.js";
import { config } from "./shared/config.js";
import { logger } from "./shared/logger.js";
import { closeDb } from "./shared/db.js";
import { closeRawDb } from "./shared/db-escape.js";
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
import { emailEventConsumer } from "./shared/email/EmailConsumer.js";
import { notificationFanoutConsumer } from "./modules/notifications/event-consumer.js";
import { closeGateway, initGateway } from "./shared/chat/gateway.js";

const app = createApp();
// Story 12.1+12.2 — wrap Express in a Node http.Server so Socket.IO can
// share the same port. initGateway attaches the WS namespace + auth
// middleware before listen() so connect attempts are never racy.
const httpServer = createServer(app);
initGateway(httpServer);

const server = httpServer.listen(config.apiPort, () => {
  logger.info({ port: config.apiPort, env: config.env }, "API listening");
  // Story 11.4 — old in-process EmailWorker no longer started. Email
  // delivery now flows through the bus: producer writes event_outbox
  // (routing_key=email.send), poller publishes to broker, EmailConsumer
  // (`email-sender`) calls EmailTransport. Worker code kept in-tree for
  // one-cycle rollback; cleanup story removes it after a stability window.
  startSmsWorker();
  startOverdueScheduler();
  // Story 11.1+11.2+11.3 — connect rabbit (async, non-blocking), then start
  // the outbox poller and consumers. Boot does NOT crash if the broker is
  // down: the poller observes !isReady() and skips ticks, rows accumulate as
  // PENDING and drain when rabbit comes back. Consumers re-attach via
  // rabbitConnection.onReady when the connection is established.
  rabbitConnection
    .connect()
    .then(async () => {
      await auditEventConsumer.start();
      await emailEventConsumer.start();
      await notificationFanoutConsumer.start();
    })
    .catch((err) => logger.error({ err }, "rabbit boot failed"));
  startEventOutboxPoller();
  bootstrapPlatformAdmin().catch((err) =>
    logger.error({ err }, "platform admin bootstrap failed"),
  );
});

function shutdown(signal: string): void {
  logger.info({ signal }, "Shutting down");
  stopSmsWorker();
  stopOverdueScheduler();
  stopEventOutboxPoller();
  void auditEventConsumer.stop();
  void emailEventConsumer.stop();
  void notificationFanoutConsumer.stop();
  void rabbitConnection.close();
  // Story 12.1+12.2 — close Socket.IO BEFORE the HTTP server so connected
  // clients receive disconnect frames cleanly (no ECONNRESET at proxies).
  void closeGateway().finally(() => {
    server.close(async () => {
      await closeDb();
      await closeRawDb();
      process.exit(0);
    });
  });
}

process.on("SIGINT", () => shutdown("SIGINT"));
process.on("SIGTERM", () => shutdown("SIGTERM"));
