import { afterAll, beforeAll, beforeEach } from "vitest";
import { prisma, closeDb } from "../shared/db.js";
import { setEmailService, MemoryEmailService } from "../shared/email/EmailService.js";

export let memoryEmail: MemoryEmailService;

beforeAll(async () => {
  process.env.NODE_ENV = "test";
  memoryEmail = new MemoryEmailService();
  setEmailService(memoryEmail);
});

beforeEach(async () => {
  const db = prisma();
  await db.$transaction([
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
});
