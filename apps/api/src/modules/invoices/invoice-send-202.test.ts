import { describe, it, expect, beforeAll, afterAll } from "vitest";
import request from "supertest";
import { createApp } from "../../app.js";
import { rawPrisma } from "../../shared/db-escape.js";
import { createWithOwner } from "../tenants/repo.js";
import { signAccess } from "../../shared/jwt.js";
import {
  SyncEmailService,
  setEmailService,
} from "../../shared/email/EmailService.js";

/**
 * Story 11.4 — direct AC1 verification.
 *
 * Two slices, each in its own seedAuthed fixture so they don't share state:
 *  - Status code is 202 (was 200) — proves the controller change.
 *  - With the OutboxEmailService re-installed, the producer writes one
 *    event_outbox row with routing_key=email.send and renderInvoicePdfId
 *    set — proves the producer signals the consumer to render.
 *
 * The "in <100ms" half of AC1 is observable manually (network tab) but not
 * deterministically asserted in CI — wall-clock times are flaky on shared
 * runners and the meaningful proof is "PDF render no longer on the request
 * path" which the renderInvoicePdfId assertion gives us.
 */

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

describe("AC1 — POST /invoices/:id/send returns 202", () => {
  it("happy path: status 202, body still has the SENT invoice DTO", async () => {
    const { token } = await seedAuthed();
    const cre = await request(app)
      .post("/invoices")
      .set("Authorization", `Bearer ${token}`)
      .send(invoiceBody);
    expect(cre.status).toBe(201);

    const send = await request(app)
      .post(`/invoices/${cre.body.data.id}/send`)
      .set("Authorization", `Bearer ${token}`);

    expect(send.status).toBe(202);
    expect(send.body.success).toBe(true);
    expect(send.body.data.status).toBe("SENT");
    expect(send.body.data.id).toBe(cre.body.data.id);
    expect(send.body.data.sentAt).not.toBeNull();
  });
});

describe("AC1 — producer writes email.send event with renderInvoicePdfId", () => {
  beforeAll(() => {
    // Flip the singleton off SyncEmailService so the actual OutboxEmailService
    // runs during this block and we can inspect the event_outbox row.
    setEmailService(null as never);
  });
  afterAll(() => {
    setEmailService(new SyncEmailService());
  });

  it("event_outbox carries one email.send row with renderInvoicePdfId set to the invoice id", async () => {
    const { token } = await seedAuthed();
    const cre = await request(app)
      .post("/invoices")
      .set("Authorization", `Bearer ${token}`)
      .send(invoiceBody);

    const send = await request(app)
      .post(`/invoices/${cre.body.data.id}/send`)
      .set("Authorization", `Bearer ${token}`);
    expect(send.status).toBe(202);

    const events = await rawPrisma().eventOutbox.findMany({
      orderBy: { createdAt: "asc" },
    });
    const emailEvents = events.filter((e) => e.routingKey === "email.send");
    expect(emailEvents).toHaveLength(1);

    const payload = emailEvents[0]!.payload as Record<string, unknown>;
    expect(payload.template).toBe("invoice-sent");
    expect(payload.to).toBe("billing@acme.test");
    expect(payload.renderInvoicePdfId).toBe(cre.body.data.id);
    // No PDF bytes on the producer-side payload — consumer renders.
    expect(payload.attachments).toBeNull();

    // The invoice.sent event from Story 11.1+11.2+11.3 still rides alongside.
    const invoiceEvents = events.filter((e) => e.routingKey === "invoice.sent");
    expect(invoiceEvents).toHaveLength(1);
  });
});
