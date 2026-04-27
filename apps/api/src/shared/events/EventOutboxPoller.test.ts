import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { rawPrisma } from "../db-escape.js";
import { processOutboxBatch } from "./EventOutboxPoller.js";
import { rabbitConnection } from "./RabbitConnection.js";
import { eventPublisher } from "./EventPublisher.js";

/**
 * Pure unit tests against the poller logic. We stub RabbitConnection so we
 * never need a real broker — what we're proving is the state-transition
 * behavior (PENDING → PUBLISHED on success, PENDING with bumped attempts on
 * failure, no-op skip when broker not ready). AC4 = "broker down → row stays
 * PENDING" is the central case here.
 */

const fakePublishChannel = {
  publish: vi.fn(),
};

beforeEach(() => {
  fakePublishChannel.publish.mockReset();
  // Default: confirm callback fires with no error → publish succeeds.
  fakePublishChannel.publish.mockImplementation(
    (_ex: string, _rk: string, _body: Buffer, _opts: unknown, cb: (e: Error | null) => void) => {
      cb(null);
      return true;
    },
  );
  vi.spyOn(rabbitConnection, "isReady").mockReturnValue(true);
  vi.spyOn(rabbitConnection, "getPublishChannel").mockReturnValue(
    fakePublishChannel as unknown as ReturnType<
      typeof rabbitConnection.getPublishChannel
    >,
  );
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("EventOutboxPoller — happy path", () => {
  it("PENDING rows → PUBLISHED on broker confirm", async () => {
    await eventPublisher().publish("invoice.sent", { tenantId: "t1", invoiceId: "i1" });
    await eventPublisher().publish("invoice.sent", { tenantId: "t1", invoiceId: "i2" });

    const result = await processOutboxBatch();
    expect(result.published).toBe(2);
    expect(result.failed).toBe(0);
    expect(fakePublishChannel.publish).toHaveBeenCalledTimes(2);

    const rows = await rawPrisma().eventOutbox.findMany();
    expect(rows.every((r) => r.status === "PUBLISHED")).toBe(true);
    expect(rows.every((r) => r.publishedAt !== null)).toBe(true);
  });

  it("publishes with persistent + correct routing key + headers", async () => {
    await eventPublisher().publish("invoice.sent", { tenantId: "t1", invoiceId: "i1" });
    await processOutboxBatch();

    const call = fakePublishChannel.publish.mock.calls[0]!;
    expect(call[0]).toBe("crm.events"); // exchange
    expect(call[1]).toBe("invoice.sent"); // routing key
    expect(call[2]).toBeInstanceOf(Buffer);
    const opts = call[3] as { persistent: boolean; headers: Record<string, string> };
    expect(opts.persistent).toBe(true);
    expect(opts.headers["x-attempts"]).toBe("0");
    expect(opts.headers["x-event-id"]).toBeTruthy();
  });
});

describe("EventOutboxPoller — AC4: broker down/failure leaves row PENDING", () => {
  it("isReady() === false → tick is a no-op; rows stay PENDING", async () => {
    vi.spyOn(rabbitConnection, "isReady").mockReturnValue(false);

    await eventPublisher().publish("invoice.sent", { tenantId: "t1", invoiceId: "i1" });
    const result = await processOutboxBatch();
    expect(result.skippedBrokerDown).toBe(true);
    expect(result.published).toBe(0);

    const rows = await rawPrisma().eventOutbox.findMany();
    expect(rows[0]!.status).toBe("PENDING");
    expect(rows[0]!.attempts).toBe(0); // never claimed
  });

  it("broker rejects publish → row stays PENDING with attempts++ and last_error set", async () => {
    fakePublishChannel.publish.mockImplementation(
      (_ex: string, _rk: string, _b: Buffer, _o: unknown, cb: (e: Error | null) => void) => {
        cb(new Error("nack"));
        return true;
      },
    );

    await eventPublisher().publish("invoice.sent", { tenantId: "t1", invoiceId: "i1" });
    const result = await processOutboxBatch();
    expect(result.retried).toBe(1);
    expect(result.published).toBe(0);

    const row = (await rawPrisma().eventOutbox.findFirst())!;
    expect(row.status).toBe("PENDING");
    expect(row.attempts).toBe(1);
    expect(row.lastError).toBe("nack");
    expect(row.nextAttemptAt.getTime()).toBeGreaterThan(Date.now());
  });

  it("exhausting maxAttempts marks the row FAILED", async () => {
    fakePublishChannel.publish.mockImplementation(
      (_ex: string, _rk: string, _b: Buffer, _o: unknown, cb: (e: Error | null) => void) => {
        cb(new Error("permanent"));
        return true;
      },
    );

    // Seed a row that's already at attempts=11 with maxAttempts=12.
    await rawPrisma().eventOutbox.create({
      data: {
        routingKey: "invoice.sent",
        payload: { tenantId: "t1" },
        attempts: 11,
        maxAttempts: 12,
        status: "PENDING",
      },
    });

    const result = await processOutboxBatch();
    expect(result.failed).toBe(1);

    const row = (await rawPrisma().eventOutbox.findFirst())!;
    expect(row.status).toBe("FAILED");
    expect(row.attempts).toBe(12);
  });
});
