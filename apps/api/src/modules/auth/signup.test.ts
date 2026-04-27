import { describe, it, expect } from "vitest";
import request from "supertest";
import { createApp } from "../../app.js";
import { prisma } from "../../shared/db.js";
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

    // Story 11.4 — email enqueue goes through SyncEmailService in tests, so
    // memoryTransport receives the verify-email synchronously. The
    // production path is producer → event_outbox (routing_key=email.send) →
    // EmailConsumer → transport; that path is covered by
    // email-service.test.ts and email-consumer.test.ts.
    await drainEmailOutbox();
    expect(memoryTransport.sent).toHaveLength(1);
    expect(memoryTransport.sent[0]!.template).toBe("verify-email");
    expect(memoryTransport.sent[0]!.to).toBe(validBody.email);
  });

  // Story 11.4 — the original "signup succeeds when SMTP is down" retry test
  // proved EmailWorker's exponential-backoff path. After 11.4 the producer
  // doesn't touch SMTP at all (writes event_outbox row inside tx; consumer
  // delivers later); SMTP failures during signup are now structurally
  // impossible — the test's claim is now a tautology of the architecture.
  // Retry semantics moved to EventConsumer (3 attempts via 30s broker-managed
  // retry queue → DLQ), which is covered by EventConsumer.test.ts.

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
