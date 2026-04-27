import { afterAll, beforeAll, beforeEach } from "vitest";
import { config } from "../shared/config.js";
import { closeDb } from "../shared/db.js";
// Test cleanup is inherently cross-tenant — truncate tables without scoping.
import { rawPrisma, closeRawDb } from "../shared/db-escape.js";
import {
  MemoryEmailTransport,
  setEmailTransport,
} from "../shared/email/EmailTransport.js";
import {
  SyncEmailService,
  setEmailService,
} from "../shared/email/EmailService.js";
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
 * Story 11.4 — emails now dispatched synchronously in tests via
 * SyncEmailService (installed in beforeAll). The helper is a no-op kept
 * for source-compat with the existing 15+ tests that call it after
 * triggering an email-producing action. Read `memoryTransport.sent`
 * directly without awaiting this; the await is harmless.
 */
export async function drainEmailOutbox(): Promise<{
  processed: number;
  sent: number;
  retried: number;
  failed: number;
}> {
  return { processed: 0, sent: 0, retried: 0, failed: 0 };
}

/** SMS counterpart of `drainEmailOutbox`. */
export async function drainSmsOutbox(): ReturnType<typeof processSmsOutboxBatch> {
  return processSmsOutboxBatch();
}

beforeAll(async () => {
  memoryTransport = new MemoryEmailTransport();
  setEmailTransport(memoryTransport);
  // Story 11.4 — bypass the bus in tests. SyncEmailService.enqueue() calls
  // emailTransport().send() directly so existing memoryTransport.sent
  // asserts keep working without per-test plumbing. The new event-bus
  // path gets dedicated coverage in email-service.test.ts +
  // email-consumer.test.ts which instantiate OutboxEmailService /
  // EmailConsumer themselves.
  setEmailService(new SyncEmailService());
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
    // Story 12.3 — order matters: messages reference conversationId; members
    // reference conversationId; both before conversations themselves.
    db.message.deleteMany(),
    db.conversationMember.deleteMany(),
    db.conversation.deleteMany(),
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
