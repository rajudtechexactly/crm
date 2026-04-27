import { rawPrisma } from "../db-escape.js";
import { logger } from "../logger.js";
import { rabbitConnection } from "./RabbitConnection.js";
import { EVENT_EXCHANGE } from "./topology.js";

/**
 * Story 11.1+11.2+11.3 — drains PENDING `event_outbox` rows and publishes
 * them to the `crm.events` topic exchange via the confirm-mode channel.
 *
 * Mirrors EmailWorker.processOutboxBatch:
 *  - SELECT ... FOR UPDATE SKIP LOCKED inside a short tx so multiple poller
 *    replicas don't double-publish.
 *  - Increment attempts on claim so a crash mid-publish doesn't double-deliver.
 *  - Confirm-mode publish: the Promise resolves only when the broker acks.
 *  - On broker-down (`!isReady()`): tick is a no-op; rows stay PENDING (AC4).
 *  - On per-row failure: leave PENDING with backoff (5s → 30s → 5m → 30m → 1h)
 *    and bump attempts; mark FAILED only after maxAttempts exhausted.
 */

const POLL_INTERVAL_MS = 2_000;
const BATCH_SIZE = 25;

const BACKOFF_SCHEDULE_MS = [
  5_000,
  30_000,
  5 * 60 * 1000,
  30 * 60 * 1000,
  60 * 60 * 1000,
];

function computeBackoffMs(attempts: number): number {
  const idx = Math.min(BACKOFF_SCHEDULE_MS.length - 1, Math.max(0, attempts - 1));
  return BACKOFF_SCHEDULE_MS[idx];
}

export async function processOutboxBatch(): Promise<{
  processed: number;
  published: number;
  retried: number;
  failed: number;
  skippedBrokerDown?: boolean;
}> {
  if (!rabbitConnection.isReady()) {
    return { processed: 0, published: 0, retried: 0, failed: 0, skippedBrokerDown: true };
  }

  const db = rawPrisma();
  const claimed = await db.$transaction(async (tx) => {
    const rows = await tx.$queryRaw<
      Array<{
        id: string;
        routing_key: string;
        payload: unknown;
        attempts: number;
        max_attempts: number;
      }>
    >`
      SELECT id, routing_key, payload, attempts, max_attempts
      FROM event_outbox
      WHERE status = 'PENDING' AND next_attempt_at <= NOW()
      ORDER BY next_attempt_at ASC
      LIMIT ${BATCH_SIZE}
      FOR UPDATE SKIP LOCKED
    `;
    if (rows.length === 0) return [];
    await tx.eventOutbox.updateMany({
      where: { id: { in: rows.map((r) => r.id) } },
      data: { attempts: { increment: 1 } },
    });
    return rows;
  });

  let published = 0;
  let retried = 0;
  let failed = 0;

  for (const row of claimed) {
    const newAttempts = row.attempts + 1;
    try {
      const channel = rabbitConnection.getPublishChannel();
      const body = Buffer.from(JSON.stringify(row.payload));
      // confirm-mode publish — resolves only when broker acks
      await new Promise<void>((resolve, reject) => {
        const ok = channel.publish(
          EVENT_EXCHANGE,
          row.routing_key,
          body,
          {
            persistent: true,
            contentType: "application/json",
            messageId: row.id,
            headers: {
              "x-event-id": row.id,
              "x-attempts": "0",
            },
          },
          (err) => {
            if (err) reject(err);
            else resolve();
          },
        );
        if (!ok) {
          // backpressure — broker buffer full; treat as failure to retry later
          reject(new Error("publish backpressured"));
        }
      });
      await db.eventOutbox.update({
        where: { id: row.id },
        data: {
          status: "PUBLISHED",
          publishedAt: new Date(),
          lastError: null,
        },
      });
      published++;
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      const exhausted = newAttempts >= row.max_attempts;
      await db.eventOutbox.update({
        where: { id: row.id },
        data: {
          status: exhausted ? "FAILED" : "PENDING",
          lastError: message.slice(0, 1000),
          nextAttemptAt: exhausted
            ? new Date()
            : new Date(Date.now() + computeBackoffMs(newAttempts)),
        },
      });
      if (exhausted) {
        failed++;
        logger.error(
          { id: row.id, routingKey: row.routing_key, err: message },
          "event-outbox row exhausted retries",
        );
      } else {
        retried++;
        logger.warn(
          {
            id: row.id,
            routingKey: row.routing_key,
            attempts: newAttempts,
            err: message,
          },
          "event-outbox publish failed, will retry",
        );
      }
    }
  }

  return { processed: claimed.length, published, retried, failed };
}

let _interval: NodeJS.Timeout | null = null;
let _running = false;

async function tick(): Promise<void> {
  if (_running) return;
  _running = true;
  try {
    await processOutboxBatch();
  } catch (err) {
    logger.error({ err }, "event-outbox poller tick failed");
  } finally {
    _running = false;
  }
}

export function startEventOutboxPoller(): void {
  if (_interval) return;
  _interval = setInterval(() => {
    void tick();
  }, POLL_INTERVAL_MS);
  _interval.unref?.();
  logger.info({ pollMs: POLL_INTERVAL_MS }, "event-outbox poller started");
}

export function stopEventOutboxPoller(): void {
  if (_interval) {
    clearInterval(_interval);
    _interval = null;
  }
}
