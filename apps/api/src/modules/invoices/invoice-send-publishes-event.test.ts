import { describe, it, expect } from "vitest";
import request from "supertest";
import { createApp } from "../../app.js";
import { rawPrisma } from "../../shared/db-escape.js";
import { createWithOwner } from "../tenants/repo.js";
import { signAccess } from "../../shared/jwt.js";

const app = createApp();

async function seedAuthed(): Promise<{ tenantId: string; token: string }> {
  const db = rawPrisma();
  const created = await db.$transaction((tx) =>
    createWithOwner(tx, {
      orgName: "Acme",
      email: "owner@example.com",
      password: "Aa1bcdefghij",
    }),
  );
  await db.user.update({
    where: { id: created.userId },
    data: { isVerified: true, role: "OWNER" },
  });
  await db.tenant.update({
    where: { id: created.tenantId },
    data: { gstin: "27ABCDE1234F1Z5" },
  });
  return {
    tenantId: created.tenantId,
    token: signAccess({
      sub: created.userId,
      tenantId: created.tenantId,
      role: "OWNER",
    }),
  };
}

const invoiceBody = {
  customerSnapshot: { name: "Acme Customer", email: "billing@acme.test" },
  issueDate: "2026-04-22",
  currency: "INR",
  lines: [
    { description: "Annual plan", quantity: "1", unitPriceCents: 100_000_00, taxRatePercent: 18 },
  ],
};

describe("AC3 — invoice send writes invoice.sent to event_outbox in same tx", () => {
  it("after POST /invoices/:id/send: exactly one event_outbox row with routing key invoice.sent and the right payload", async () => {
    const { token, tenantId } = await seedAuthed();
    const cre = await request(app)
      .post("/invoices")
      .set("Authorization", `Bearer ${token}`)
      .send(invoiceBody);
    expect(cre.status).toBe(201);

    const send = await request(app)
      .post(`/invoices/${cre.body.data.id}/send`)
      .set("Authorization", `Bearer ${token}`);
    expect(send.status).toBe(202);
    expect(send.body.data.status).toBe("SENT");

    // Only the invoice.sent event was written via the event-bus producer
    // (Story 11.1+11.2+11.3). The email enqueue went through SyncEmailService
    // in tests (Story 11.4 test bypass) so no event_outbox row for email.send.
    const events = await rawPrisma().eventOutbox.findMany();
    expect(events).toHaveLength(1);
    expect(events[0]!.routingKey).toBe("invoice.sent");
    expect(events[0]!.status).toBe("PENDING");

    const payload = events[0]!.payload as Record<string, unknown>;
    expect(payload.tenantId).toBe(tenantId);
    expect(payload.invoiceId).toBe(cre.body.data.id);
    expect(payload.invoiceNumber).toBe(cre.body.data.number);
    expect(payload.customerEmail).toBe("billing@acme.test");
    expect(typeof payload.sentAt).toBe("string");
  });

  it("send fails (no customer email) → no event row written (atomicity)", async () => {
    const { token } = await seedAuthed();
    const cre = await request(app)
      .post("/invoices")
      .set("Authorization", `Bearer ${token}`)
      .send({
        ...invoiceBody,
        customerSnapshot: { name: "Walk-in Customer" },
      });
    expect(cre.status).toBe(201);

    const send = await request(app)
      .post(`/invoices/${cre.body.data.id}/send`)
      .set("Authorization", `Bearer ${token}`);
    expect(send.status).toBe(422);

    const events = await rawPrisma().eventOutbox.findMany();
    expect(events).toHaveLength(0);
  });
});
