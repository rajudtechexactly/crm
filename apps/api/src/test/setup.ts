import { afterAll, beforeAll, beforeEach } from "vitest";
import { closeDb } from "../shared/db.js";
// Test cleanup is inherently cross-tenant — truncate tables without scoping.
import { rawPrisma, closeRawDb } from "../shared/db-escape.js";
import {
  MemoryEmailTransport,
  setEmailTransport,
} from "../shared/email/EmailTransport.js";
import { processOutboxBatch } from "../shared/email/EmailWorker.js";

export let memoryTransport: MemoryEmailTransport;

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

beforeAll(async () => {
  process.env.NODE_ENV = "test";
  memoryTransport = new MemoryEmailTransport();
  setEmailTransport(memoryTransport);
});

beforeEach(async () => {
  const db = rawPrisma();
  await db.$transaction([
    db.lead.deleteMany(),
    db.invite.deleteMany(),
    db.passwordResetToken.deleteMany(),
    db.emailVerificationToken.deleteMany(),
    db.emailOutbox.deleteMany(),
    db.user.deleteMany(),
    db.tenant.deleteMany(),
  ]);
  memoryTransport.sent.length = 0;
  memoryTransport.shouldFail = false;
});

afterAll(async () => {
  await closeDb();
  await closeRawDb();
});
