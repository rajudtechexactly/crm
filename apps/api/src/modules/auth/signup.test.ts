import { describe, it, expect } from "vitest";
import request from "supertest";
import { createApp } from "../../app.js";
import { prisma } from "../../shared/db.js";
import { rawPrisma } from "../../shared/db-escape.js";
import { drainEmailOutbox, memoryTransport } from "../../test/setup.js";
import { hasRole } from "../../shared/rbac.js";

const app = createApp();

const validBody = {
  name: "Acme Owner",
  email: "owner@example.com",
  password: "Aa1bcdefghij",
  orgName: "Acme Co",
};

describe("POST /auth/signup", () => {
  it("creates tenant + user in one tx and sends verify email", async () => {
    const res = await request(app).post("/auth/signup").send(validBody);
    expect(res.status).toBe(201);
    expect(res.body.success).toBe(true);
    expect(res.body.data).toEqual({
      tenantId: expect.any(String),
      userId: expect.any(String),
    });

    const db = prisma();
    const tenants = await db.tenant.findMany();
    const users = await db.user.findMany();
    expect(tenants).toHaveLength(1);
    expect(users).toHaveLength(1);
    expect(users[0]!.role).toBe("OWNER");
    expect(hasRole(users[0]!.role, "ADMIN")).toBe(true);
    expect(users[0]!.isVerified).toBe(false);
    expect(users[0]!.tenantId).toBe(tenants[0]!.id);

    // Outbox row enqueued in the same tx as user creation; worker drain delivers.
    const outbox = await rawPrisma().emailOutbox.findMany();
    expect(outbox).toHaveLength(1);
    expect(outbox[0]!.template).toBe("verify-email");
    expect(outbox[0]!.toAddress).toBe(validBody.email);
    expect(outbox[0]!.status).toBe("PENDING");

    await drainEmailOutbox();
    expect(memoryTransport.sent).toHaveLength(1);
    expect(memoryTransport.sent[0]!.template).toBe("verify-email");
    expect(memoryTransport.sent[0]!.to).toBe(validBody.email);

    const sentRow = await rawPrisma().emailOutbox.findFirst();
    expect(sentRow!.status).toBe("SENT");
    expect(sentRow!.sentAt).not.toBeNull();
  });

  it("signup succeeds even when SMTP is down — outbox retries the email later", async () => {
    // Transient transport failure must NOT roll back the user. The outbox row
    // is what guarantees eventual delivery.
    memoryTransport.shouldFail = true;
    const res = await request(app).post("/auth/signup").send(validBody);
    expect(res.status).toBe(201);

    const db = prisma();
    expect(await db.tenant.count()).toBe(1);
    expect(await db.user.count()).toBe(1);
    expect(await db.emailVerificationToken.count()).toBe(1);

    await drainEmailOutbox(); // first attempt fails
    let row = await rawPrisma().emailOutbox.findFirst();
    expect(row!.status).toBe("PENDING");
    expect(row!.attempts).toBe(1);
    expect(row!.lastError).toContain("transport-failed");
    expect(row!.nextAttemptAt.getTime()).toBeGreaterThan(Date.now());

    // SMTP comes back online — fast-forward by clearing nextAttemptAt and draining.
    memoryTransport.shouldFail = false;
    await rawPrisma().emailOutbox.update({
      where: { id: row!.id },
      data: { nextAttemptAt: new Date() },
    });
    await drainEmailOutbox();
    row = await rawPrisma().emailOutbox.findFirst();
    expect(row!.status).toBe("SENT");
    expect(memoryTransport.sent).toHaveLength(1);
  });

  it("rejects duplicate email with 409 EMAIL_IN_USE", async () => {
    await request(app).post("/auth/signup").send(validBody).expect(201);
    const res = await request(app).post("/auth/signup").send(validBody);
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe("EMAIL_IN_USE");
  });

  it("rejects invalid email with VALIDATION_ERROR", async () => {
    const res = await request(app)
      .post("/auth/signup")
      .send({ ...validBody, email: "not-an-email" });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("VALIDATION_ERROR");
    expect(res.body.error.details.map((d: { field: string }) => d.field)).toContain(
      "email",
    );
  });

  it("rejects weak password", async () => {
    const res = await request(app)
      .post("/auth/signup")
      .send({ ...validBody, password: "short" });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("VALIDATION_ERROR");
  });
});
