import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import request from "supertest";
import { createApp } from "../../app.js";
import { rawPrisma } from "../db-escape.js";
import { signAccess } from "../jwt.js";
import { createWithOwner } from "../../modules/tenants/repo.js";
import { memoryTransport } from "../../test/setup.js";
import { rabbitConnection } from "../events/RabbitConnection.js";
import type { EmailSendPayload } from "../events/types.js";

/**
 * Story 11.4 — directly exercise the EmailConsumer's handler by simulating
 * what the EventConsumer base class would invoke. Two paths covered:
 *
 *   - Plain `email.send` event (no attachments, no renderInvoicePdfId) →
 *     transport receives template + to + payload as-is.
 *   - `renderInvoicePdfId` set → consumer loads invoice + tenant + renders
 *     PDF + attaches as application/pdf before calling transport.
 *
 * AC5 (3 throws → DLQ) is covered generically by EventConsumer.test.ts; we
 * don't reproduce the broker-channel mock here. What's specific to this
 * file is the email-dispatch + on-demand render glue.
 */

const app = createApp();

async function seedInvoice(): Promise<{ invoiceId: string; tenantId: string; number: string; token: string }> {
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
  const token = signAccess({
    sub: created.userId,
    tenantId: created.tenantId,
    role: "OWNER",
  });
  const cre = await request(app)
    .post("/invoices")
    .set("Authorization", `Bearer ${token}`)
    .send({
      customerSnapshot: { name: "Acme Customer", email: "billing@acme.test" },
      issueDate: "2026-04-22",
      currency: "INR",
      lines: [
        {
          description: "Annual plan",
          quantity: "1",
          unitPriceCents: 100_000_00,
          taxRatePercent: 18,
        },
      ],
    });
  return {
    invoiceId: cre.body.data.id,
    tenantId: created.tenantId,
    number: cre.body.data.number,
    token,
  };
}

beforeEach(() => {
  vi.spyOn(rabbitConnection, "isReady").mockReturnValue(true);
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("EmailConsumer — Story 11.4 dispatch", () => {
  it("ignores non-email.send routing keys (no-op, no throw)", async () => {
    const { handleEmailSend } = await import("./EmailConsumer.js");
    await handleEmailSend({
      routingKey: "invoice.sent",
      payload: { template: "invoice-sent", to: "x@y.test", payload: {} },
    });
    expect(memoryTransport.sent).toHaveLength(0);
  });

  it("plain email.send → calls transport with template + to + payload", async () => {
    const { handleEmailSend } = await import("./EmailConsumer.js");
    await handleEmailSend({
      routingKey: "email.send",
      payload: {
        template: "invoice-sent",
        to: "billing@acme.test",
        payload: {
          invoiceNumber: "INV-X",
          customerName: "C",
          totalFormatted: "₹100",
          tenantName: "T",
        },
      } as EmailSendPayload,
    });

    expect(memoryTransport.sent).toHaveLength(1);
    expect(memoryTransport.sent[0]!.template).toBe("invoice-sent");
    expect(memoryTransport.sent[0]!.to).toBe("billing@acme.test");
    expect(memoryTransport.sent[0]!.attachments).toBeUndefined();
  });

  it("renderInvoicePdfId set → consumer loads invoice, renders PDF, attaches application/pdf", async () => {
    const { invoiceId, number } = await seedInvoice();
    const { handleEmailSend } = await import("./EmailConsumer.js");

    await handleEmailSend({
      routingKey: "email.send",
      payload: {
        template: "invoice-sent",
        to: "billing@acme.test",
        payload: {
          invoiceNumber: number,
          customerName: "Acme Customer",
          totalFormatted: "₹1,18,000.00",
          tenantName: "Acme",
        },
        renderInvoicePdfId: invoiceId,
      } as EmailSendPayload,
    });

    expect(memoryTransport.sent).toHaveLength(1);
    const last = memoryTransport.sent[0]!;
    expect(last.attachments).toHaveLength(1);
    const att = last.attachments![0]!;
    expect(att.contentType).toBe("application/pdf");
    expect(att.filename).toBe(`${number}.pdf`);
    expect(att.content.subarray(0, 4).toString("ascii")).toBe("%PDF");
  }, 30_000);

  it("missing invoice for renderInvoicePdfId → throws (lands in DLQ via EventConsumer base class)", async () => {
    const { handleEmailSend } = await import("./EmailConsumer.js");

    await expect(
      handleEmailSend({
        routingKey: "email.send",
        payload: {
          template: "invoice-sent",
          to: "x@y.test",
          payload: { invoiceNumber: "x", customerName: "x", totalFormatted: "x", tenantName: "x" },
          renderInvoicePdfId: "00000000-0000-0000-0000-000000000abc",
        } as EmailSendPayload,
      }),
    ).rejects.toThrow();
    expect(memoryTransport.sent).toHaveLength(0);
  });
});
