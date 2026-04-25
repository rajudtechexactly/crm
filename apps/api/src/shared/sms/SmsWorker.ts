import { rawPrisma } from "../db-escape.js";
import { logger } from "../logger.js";
import { smsTransport } from "./SmsTransport.js";
import type { TemplateName, TemplatePayload } from "./templates.js";

const POLL_INTERVAL_MS = 2_000;
const BATCH_SIZE = 10;
const BASE_BACKOFF_MS = 30_000;
const MAX_BACKOFF_MS = 60 * 60 * 1000;

function computeBackoffMs(attempts: number): number {
  // 30s, 1m, 2m, 4m, ... capped at 1h. `attempts` is the new attempt count
  // (i.e., 1 means "first failure"); shift by one so the first retry is +30s.
  const exp = Math.min(8, Math.max(0, attempts - 1));
  return Math.min(MAX_BACKOFF_MS, BASE_BACKOFF_MS * 2 ** exp);
}

/**
 * Drain up to {@link BATCH_SIZE} PENDING sms_outbox rows whose
 * `nextAttemptAt` has elapsed. Mirror of EmailWorker — same FOR UPDATE SKIP
 * LOCKED claim, same backoff schedule, same FAILED-on-exhausted policy. The
 * provider-routing dispatch (+91 → MSG91, else → Twilio) lives in the
 * configured `SmsTransport`, not here.
 */
export async function processSmsOutboxBatch(): Promise<{
  processed: number;
  sent: number;
  retried: number;
  failed: number;
}> {
  const db = rawPrisma();

  const claimed = await db.$transaction(async (tx) => {
    const rows = await tx.$queryRaw<
      Array<{
        id: string;
        template: string;
        to_address: string;
        payload: unknown;
        attempts: number;
        max_attempts: number;
      }>
    >`
      SELECT id, template, to_address, payload, attempts, max_attempts
      FROM sms_outbox
      WHERE status = 'PENDING' AND next_attempt_at <= NOW()
      ORDER BY next_attempt_at ASC
      LIMIT ${BATCH_SIZE}
      FOR UPDATE SKIP LOCKED
    `;
    if (rows.length === 0) return [];
    // Bump attempts immediately so a crash mid-send doesn't double-deliver
    // when the worker restarts. The next iteration will see attempts > 0 and
    // honor the backoff schedule.
    await tx.smsOutbox.updateMany({
      where: { id: { in: rows.map((r) => r.id) } },
      data: { attempts: { increment: 1 } },
    });
    return rows;
  });

  let sent = 0;
  let retried = 0;
  let failed = 0;

  for (const row of claimed) {
    const newAttempts = row.attempts + 1;
    try {
      const payload = (row.payload as Record<string, unknown>) ?? {};
      await smsTransport().send(
        row.template as TemplateName,
        row.to_address,
        payload as TemplatePayload<TemplateName>,
      );
      await db.smsOutbox.update({
        where: { id: row.id },
        data: {
          status: "SENT",
          sentAt: new Date(),
          lastError: null,
        },
      });
      sent++;
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      const exhausted = newAttempts >= row.max_attempts;
      await db.smsOutbox.update({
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
          { id: row.id, template: row.template, to: row.to_address, err: message },
          "sms-outbox row exhausted retries",
        );
      } else {
        retried++;
        logger.warn(
          {
            id: row.id,
            template: row.template,
            to: row.to_address,
            attempts: newAttempts,
            err: message,
          },
          "sms-outbox send failed, will retry",
        );
      }
    }
  }

  return { processed: claimed.length, sent, retried, failed };
}

let _interval: NodeJS.Timeout | null = null;
let _running = false;

async function tick(): Promise<void> {
  if (_running) return; // overlap guard
  _running = true;
  try {
    await processSmsOutboxBatch();
  } catch (err) {
    logger.error({ err }, "sms worker tick failed");
  } finally {
    _running = false;
  }
}

export function startSmsWorker(): void {
  if (_interval) return;
  _interval = setInterval(() => {
    void tick();
  }, POLL_INTERVAL_MS);
  // unref so the interval doesn't keep the process alive on its own
  _interval.unref?.();
  logger.info({ pollMs: POLL_INTERVAL_MS }, "sms worker started");
}

export function stopSmsWorker(): void {
  if (_interval) {
    clearInterval(_interval);
    _interval = null;
  }
}
