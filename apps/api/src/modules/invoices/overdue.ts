import cron, { type ScheduledTask } from "node-cron";
import { config } from "../../shared/config.js";
import { rawPrisma } from "../../shared/db-escape.js";
import { logger } from "../../shared/logger.js";

/**
 * Find every SENT invoice whose `due_date` is in the past and flip it to
 * OVERDUE in a single statement. Cross-tenant by design — the daily sweep
 * runs across the whole DB and the table column itself carries `tenant_id`,
 * so there's no leakage.
 *
 * Returns the row count for logging + assertions in tests.
 */
export async function processOverdueBatch(): Promise<{ flipped: number }> {
  // Compare against today's UTC midnight: an invoice with due_date 2026-04-22
  // becomes overdue at 2026-04-23 00:00 UTC. Using the day boundary avoids
  // flipping rows that are due "today" but not yet past.
  const now = new Date();
  const todayUtc = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()),
  );
  const result = await rawPrisma().invoice.updateMany({
    where: {
      status: "SENT",
      dueDate: { lt: todayUtc },
    },
    data: { status: "OVERDUE" },
  });
  if (result.count > 0) {
    logger.info({ flipped: result.count }, "overdue sweep flipped invoices");
  }
  return { flipped: result.count };
}

let _task: ScheduledTask | null = null;
let _running = false;

async function tick(): Promise<void> {
  if (_running) return;
  _running = true;
  try {
    await processOverdueBatch();
  } catch (err) {
    logger.error({ err }, "overdue sweep failed");
  } finally {
    _running = false;
  }
}

export function startOverdueScheduler(): void {
  if (_task) return;
  if (!cron.validate(config.overdueCron)) {
    logger.warn(
      { schedule: config.overdueCron },
      "OVERDUE_CRON is not a valid cron expression — overdue sweep disabled",
    );
    return;
  }
  _task = cron.schedule(config.overdueCron, () => {
    void tick();
  });
  logger.info({ schedule: config.overdueCron }, "overdue scheduler started");
}

export function stopOverdueScheduler(): void {
  if (_task) {
    _task.stop();
    _task = null;
  }
}
