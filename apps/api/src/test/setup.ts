import { afterAll, beforeAll, beforeEach } from "vitest";
import { config } from "../shared/config.js";
import { closeDb } from "../shared/db.js";
// Test cleanup is inherently cross-tenant — truncate tables without scoping.
import { rawPrisma, closeRawDb } from "../shared/db-escape.js";
import {
  MemoryEmailTransport,
  setEmailTransport,
} from "../shared/email/EmailTransport.js";
import { processOutboxBatch } from "../shared/email/EmailWorker.js";
import {
  MemorySmsTransport,
  setSmsTransport,
} from "../shared/sms/SmsTransport.js";
import { processSmsOutboxBatch } from "../shared/sms/SmsWorker.js";
import {
  MemoryFileStorage,
  setFileStorage,
} from "../shared/storage/FileStorage.js";

// Belt-and-suspenders guard. The harness truncates every business table in
// beforeEach — if it ever points at the dev/prod database, that's destruction
// of real data. Refuse to run unless the connected DB name ends in `_test`.
function assertTestDb(): void {
  let dbName: string;
  try {
    dbName = new URL(config.databaseUrl).pathname.replace(/^\//, "");
  } catch {
    throw new Error(
      `[test setup] Could not parse DATABASE_URL_TEST: ${config.databaseUrl}`,
    );
  }
  if (!dbName.endsWith("_test")) {
    throw new Error(
      `[test setup] Refusing to run — database "${dbName}" does not end in "_test".\n` +
        `Set DATABASE_URL_TEST in .env to a dedicated test database (e.g. postgres://.../crm_test).\n` +
        `The test harness truncates every business table in beforeEach.`,
    );
  }
}
assertTestDb();

export let memoryTransport: MemoryEmailTransport;
export let memorySmsTransport: MemorySmsTransport;
export let memoryFileStorage: MemoryFileStorage;

/**
 * Drains the email outbox synchronously by running one worker iteration.
 * Tests that need to assert that an email was sent should call this AFTER
 * triggering the action that enqueues the row, then read `memoryTransport.sent`.
 *
 * Returns the per-row outcomes so tests can assert on retry / failure paths.
 */
export async function drainEmailOutbox(): ReturnType<typeof processOutboxBatch> {
  return processOutboxBatch();
}

/** SMS counterpart of `drainEmailOutbox`. */
export async function drainSmsOutbox(): ReturnType<typeof processSmsOutboxBatch> {
  return processSmsOutboxBatch();
}

beforeAll(async () => {
  memoryTransport = new MemoryEmailTransport();
  setEmailTransport(memoryTransport);
  memorySmsTransport = new MemorySmsTransport();
  setSmsTransport(memorySmsTransport);
  memoryFileStorage = new MemoryFileStorage();
  setFileStorage(memoryFileStorage);
});

beforeEach(async () => {
  const db = rawPrisma();
  // Lead has a FK back to Contact (`converted_contact_id`); null it out before
  // dropping contacts so the constraint doesn't get in the way.
  await db.lead.updateMany({ data: { convertedContactId: null } });
  await db.$transaction([
    db.auditLog.deleteMany(),
    db.notificationPreference.deleteMany(),
    db.notification.deleteMany(),
    db.dealStageHistory.deleteMany(),
    db.deal.deleteMany(),
    db.dealStage.deleteMany(),
    db.payment.deleteMany(),
    db.invoiceAuditLog.deleteMany(),
    db.invoiceLineItem.deleteMany(),
    db.invoice.deleteMany(),
    db.invoiceCounter.deleteMany(),
    db.leadActivity.deleteMany(),
    db.contact.deleteMany(),
    db.lead.deleteMany(),
    db.invite.deleteMany(),
    db.passwordResetToken.deleteMany(),
    db.emailVerificationToken.deleteMany(),
    db.emailOutbox.deleteMany(),
    db.smsOutbox.deleteMany(),
    db.eventOutbox.deleteMany(),
    db.user.deleteMany(),
    db.tenant.deleteMany(),
    db.platformAdmin.deleteMany(),
  ]);
  memoryTransport.sent.length = 0;
  memoryTransport.shouldFail = false;
  memorySmsTransport.sent.length = 0;
  memorySmsTransport.shouldFail = false;
  memoryFileStorage.uploaded.length = 0;
  memoryFileStorage.destroyed.length = 0;
  memoryFileStorage.shouldFail = false;
});

afterAll(async () => {
  await closeDb();
  await closeRawDb();
});
