import { afterAll, beforeAll, beforeEach } from "vitest";
import { closeDb } from "../shared/db.js";
// Test cleanup is inherently cross-tenant — truncate tables without scoping.
import { rawPrisma, closeRawDb } from "../shared/db-escape.js";
import { setEmailService, MemoryEmailService } from "../shared/email/EmailService.js";

export let memoryEmail: MemoryEmailService;

beforeAll(async () => {
  process.env.NODE_ENV = "test";
  memoryEmail = new MemoryEmailService();
  setEmailService(memoryEmail);
});

beforeEach(async () => {
  const db = rawPrisma();
  await db.$transaction([
    db.lead.deleteMany(),
    db.invite.deleteMany(),
    db.passwordResetToken.deleteMany(),
    db.emailVerificationToken.deleteMany(),
    db.user.deleteMany(),
    db.tenant.deleteMany(),
  ]);
  memoryEmail.sent.length = 0;
  memoryEmail.shouldFail = false;
});

afterAll(async () => {
  await closeDb();
  await closeRawDb();
});
