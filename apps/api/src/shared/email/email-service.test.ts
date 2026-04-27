import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { rawPrisma } from "../db-escape.js";
import {
  SyncEmailService,
  emailService,
  setEmailService,
} from "./EmailService.js";
import { memoryTransport } from "../../test/setup.js";

/**
 * Story 11.4 — verify the producer-side semantics directly.
 *
 * The test harness installs SyncEmailService globally so behavior tests
 * (`invoice-send.test.ts` etc.) can keep asserting `memoryTransport.sent`.
 * This file flips the singleton back to OutboxEmailService for its own
 * cases, exercises the real event_outbox write path, then restores
 * SyncEmailService for the rest of the run.
 */

beforeEach(() => {
  // Clear the singleton; next emailService() call lazily creates a fresh
  // OutboxEmailService.
  setEmailService(null as never);
});

afterEach(() => {
  setEmailService(new SyncEmailService());
});

describe("OutboxEmailService — Story 11.4 producer writes event_outbox", () => {
  it("enqueue writes one event_outbox row with routing_key=email.send and payload shape", async () => {
    await emailService().enqueue("invoice-sent", "billing@acme.test", {
      invoiceNumber: "INV-2026-0001",
      customerName: "Acme",
      totalFormatted: "₹1,18,000.00",
      tenantName: "MyOrg",
    });

    const rows = await rawPrisma().eventOutbox.findMany();
    expect(rows).toHaveLength(1);
    const row = rows[0]!;
    expect(row.routingKey).toBe("email.send");
    expect(row.status).toBe("PENDING");

    const payload = row.payload as Record<string, unknown>;
    expect(payload.template).toBe("invoice-sent");
    expect(payload.to).toBe("billing@acme.test");
    expect(payload.attachments).toBeNull();
    expect(payload.renderInvoicePdfId).toBeNull();
    const inner = payload.payload as Record<string, unknown>;
    expect(inner.invoiceNumber).toBe("INV-2026-0001");
    expect(inner.tenantName).toBe("MyOrg");

    // Producer doesn't call the transport — bus consumer's job.
    expect(memoryTransport.sent).toHaveLength(0);
  });

  it("renderInvoicePdfId is preserved on the payload for the consumer", async () => {
    await emailService().enqueue(
      "invoice-sent",
      "billing@acme.test",
      {
        invoiceNumber: "INV-2026-0002",
        customerName: "Acme",
        totalFormatted: "₹100",
        tenantName: "MyOrg",
      },
      { renderInvoicePdfId: "00000000-0000-0000-0000-000000000abc" },
    );

    const row = (await rawPrisma().eventOutbox.findFirst())!;
    const payload = row.payload as Record<string, unknown>;
    expect(payload.renderInvoicePdfId).toBe(
      "00000000-0000-0000-0000-000000000abc",
    );
  });

  it("base64 attachments ride on the payload (pre-rendered cases)", async () => {
    const fakeBytes = Buffer.from("hello pdf", "utf8").toString("base64");

    await emailService().enqueue(
      "invoice-sent",
      "billing@acme.test",
      {
        invoiceNumber: "INV-2026-0003",
        customerName: "Acme",
        totalFormatted: "₹100",
        tenantName: "MyOrg",
      },
      {
        attachments: [
          {
            filename: "x.pdf",
            contentBase64: fakeBytes,
            contentType: "application/pdf",
          },
        ],
      },
    );

    const row = (await rawPrisma().eventOutbox.findFirst())!;
    const payload = row.payload as Record<string, unknown>;
    const attachments = payload.attachments as Array<{
      filename: string;
      contentBase64: string;
      contentType: string;
    }>;
    expect(attachments).toHaveLength(1);
    expect(attachments[0]!.filename).toBe("x.pdf");
    expect(attachments[0]!.contentBase64).toBe(fakeBytes);
  });
});
