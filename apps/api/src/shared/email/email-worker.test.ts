import { describe, it, expect } from "vitest";
import { rawPrisma } from "../db-escape.js";
import { processOutboxBatch } from "./EmailWorker.js";
import { memoryTransport } from "../../test/setup.js";

async function enqueue(opts?: {
  template?: "verify-email";
  to?: string;
  payload?: unknown;
  maxAttempts?: number;
  nextAttemptAt?: Date;
}) {
  return rawPrisma().emailOutbox.create({
    data: {
      template: opts?.template ?? "verify-email",
      toAddress: opts?.to ?? "user@example.com",
      payload: (opts?.payload ?? {
        orgName: "Acme",
        verifyUrl: "https://app/verify?token=abc",
      }) as never,
      maxAttempts: opts?.maxAttempts ?? 5,
      nextAttemptAt: opts?.nextAttemptAt ?? new Date(),
    },
  });
}

describe("EmailWorker.processOutboxBatch", () => {
  it("delivers PENDING rows and marks them SENT", async () => {
    const a = await enqueue({ to: "a@example.com" });
    const b = await enqueue({ to: "b@example.com" });

    const result = await processOutboxBatch();
    expect(result).toMatchObject({ processed: 2, sent: 2, retried: 0, failed: 0 });
    expect(memoryTransport.sent.map((s) => s.to).sort()).toEqual([
      "a@example.com",
      "b@example.com",
    ]);

    const rows = await rawPrisma().emailOutbox.findMany({
      where: { id: { in: [a.id, b.id] } },
    });
    for (const r of rows) {
      expect(r.status).toBe("SENT");
      expect(r.attempts).toBe(1);
      expect(r.sentAt).not.toBeNull();
    }
  });

  it("schedules a retry with backoff when the transport fails", async () => {
    memoryTransport.shouldFail = true;
    const row = await enqueue({ to: "fail@example.com" });

    const before = Date.now();
    const result = await processOutboxBatch();
    expect(result).toMatchObject({ processed: 1, sent: 0, retried: 1, failed: 0 });

    const after = await rawPrisma().emailOutbox.findUnique({
      where: { id: row.id },
    });
    expect(after!.status).toBe("PENDING");
    expect(after!.attempts).toBe(1);
    expect(after!.lastError).toContain("transport-failed");
    // First retry is +30s.
    expect(after!.nextAttemptAt.getTime()).toBeGreaterThanOrEqual(before + 25_000);
  });

  it("marks the row FAILED once max_attempts is exhausted", async () => {
    memoryTransport.shouldFail = true;
    const row = await enqueue({ to: "doomed@example.com", maxAttempts: 1 });

    const result = await processOutboxBatch();
    expect(result).toMatchObject({ processed: 1, failed: 1 });

    const after = await rawPrisma().emailOutbox.findUnique({
      where: { id: row.id },
    });
    expect(after!.status).toBe("FAILED");
    expect(after!.attempts).toBe(1);
  });

  it("ignores rows whose nextAttemptAt is in the future", async () => {
    await enqueue({ nextAttemptAt: new Date(Date.now() + 60_000) });
    const result = await processOutboxBatch();
    expect(result.processed).toBe(0);
    expect(memoryTransport.sent).toHaveLength(0);
  });
});
