import { describe, it, expect } from "vitest";
import { rawPrisma } from "../db-escape.js";
import { processSmsOutboxBatch } from "./SmsWorker.js";
import { memorySmsTransport } from "../../test/setup.js";

async function enqueue(opts?: {
  template?: "invoice-sent";
  to?: string;
  payload?: unknown;
  maxAttempts?: number;
  nextAttemptAt?: Date;
}) {
  return rawPrisma().smsOutbox.create({
    data: {
      template: opts?.template ?? "invoice-sent",
      toAddress: opts?.to ?? "+919876543210",
      payload: (opts?.payload ?? {
        tenantName: "Acme",
        invoiceNumber: "INV-2026-0001",
        totalFormatted: "₹1,180.00",
        paymentUrl: "https://stripe.test/cs_xxx",
      }) as never,
      maxAttempts: opts?.maxAttempts ?? 5,
      nextAttemptAt: opts?.nextAttemptAt ?? new Date(),
    },
  });
}

describe("SmsWorker.processSmsOutboxBatch", () => {
  it("delivers PENDING rows and marks them SENT", async () => {
    const a = await enqueue({ to: "+919876500001" });
    const b = await enqueue({ to: "+919876500002" });

    const result = await processSmsOutboxBatch();
    expect(result).toMatchObject({ processed: 2, sent: 2, retried: 0, failed: 0 });
    expect(memorySmsTransport.sent.map((s) => s.to).sort()).toEqual([
      "+919876500001",
      "+919876500002",
    ]);

    const rows = await rawPrisma().smsOutbox.findMany({
      where: { id: { in: [a.id, b.id] } },
    });
    for (const r of rows) {
      expect(r.status).toBe("SENT");
      expect(r.attempts).toBe(1);
      expect(r.sentAt).not.toBeNull();
    }
  });

  it("schedules a retry with backoff when the transport fails", async () => {
    memorySmsTransport.shouldFail = true;
    const row = await enqueue({ to: "+919876500003" });

    const before = Date.now();
    const result = await processSmsOutboxBatch();
    expect(result).toMatchObject({ processed: 1, sent: 0, retried: 1, failed: 0 });

    const after = await rawPrisma().smsOutbox.findUnique({
      where: { id: row.id },
    });
    expect(after!.status).toBe("PENDING");
    expect(after!.attempts).toBe(1);
    expect(after!.lastError).toContain("transport-failed");
    // First retry is +30s.
    expect(after!.nextAttemptAt.getTime()).toBeGreaterThanOrEqual(before + 25_000);
  });

  it("marks the row FAILED once max_attempts is exhausted", async () => {
    memorySmsTransport.shouldFail = true;
    const row = await enqueue({ to: "+919876500004", maxAttempts: 1 });

    const result = await processSmsOutboxBatch();
    expect(result).toMatchObject({ processed: 1, failed: 1 });

    const after = await rawPrisma().smsOutbox.findUnique({
      where: { id: row.id },
    });
    expect(after!.status).toBe("FAILED");
    expect(after!.attempts).toBe(1);
  });

  it("ignores rows whose nextAttemptAt is in the future", async () => {
    await enqueue({ nextAttemptAt: new Date(Date.now() + 60_000) });
    const result = await processSmsOutboxBatch();
    expect(result.processed).toBe(0);
    expect(memorySmsTransport.sent).toHaveLength(0);
  });
});
