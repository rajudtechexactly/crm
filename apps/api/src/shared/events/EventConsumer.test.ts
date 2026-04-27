import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { EventConsumer } from "./EventConsumer.js";
import { rabbitConnection } from "./RabbitConnection.js";

/**
 * Pure unit tests against the EventConsumer base class. We stub the channel
 * so AC5 (nack + retry × 3 → DLQ) is provable without a live broker — the
 * thing we're proving is the message-routing logic, not amqplib's behavior.
 *
 * The test channel records every publish/sendToQueue/ack/nack call so we can
 * assert: success → ack, throw → republish to crm.events.retry with
 * x-attempts++, after MAX_DELIVERY_ATTEMPTS → sendToQueue(dlq) + ack.
 */

type Recorded = {
  publishedToRetry: Array<{ routingKey: string; headers: Record<string, unknown> }>;
  sentToDlq: Array<{ queue: string; headers: Record<string, unknown>; body: Buffer }>;
  acked: number;
  nacked: number;
};

function makeChannel(rec: Recorded) {
  return {
    assertQueue: vi.fn().mockResolvedValue(undefined),
    bindQueue: vi.fn().mockResolvedValue(undefined),
    consume: vi.fn().mockResolvedValue({ consumerTag: "tag-1" }),
    publish: vi.fn(
      (_exchange: string, routingKey: string, _body: Buffer, opts: { headers: Record<string, unknown> }) => {
        rec.publishedToRetry.push({ routingKey, headers: { ...opts.headers } });
        return true;
      },
    ),
    sendToQueue: vi.fn(
      (queue: string, body: Buffer, opts: { headers: Record<string, unknown> }) => {
        rec.sentToDlq.push({ queue, body, headers: { ...opts.headers } });
        return true;
      },
    ),
    ack: vi.fn(() => rec.acked++),
    nack: vi.fn(() => rec.nacked++),
    cancel: vi.fn().mockResolvedValue(undefined),
  };
}

function makeMessage(payload: object, attempts = 0, routingKey = "invoice.sent") {
  return {
    fields: { routingKey, deliveryTag: 1, redelivered: false, exchange: "crm.events" },
    properties: {
      messageId: "msg-1",
      contentType: "application/json",
      headers: { "x-attempts": String(attempts), "x-event-id": "evt-1" },
    },
    content: Buffer.from(JSON.stringify(payload)),
  };
}

let rec: Recorded;
let channel: ReturnType<typeof makeChannel>;

beforeEach(() => {
  rec = { publishedToRetry: [], sentToDlq: [], acked: 0, nacked: 0 };
  channel = makeChannel(rec);
  vi.spyOn(rabbitConnection, "isReady").mockReturnValue(true);
  vi.spyOn(rabbitConnection, "getConsumerChannel").mockReturnValue(
    channel as unknown as ReturnType<typeof rabbitConnection.getConsumerChannel>,
  );
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("EventConsumer — happy path", () => {
  it("handler resolves → message is ack'd, nothing republished", async () => {
    const consumer = new EventConsumer({
      name: "test-success",
      bindings: ["invoice.*"],
      handler: async () => undefined,
    });
    await consumer.start();

    // Pull out the actual handler the consume() callback received and invoke
    // it directly with a synthetic message.
    const consumeCb = channel.consume.mock.calls[0]![1] as (m: object | null) => void;
    consumeCb(makeMessage({ tenantId: "t" }));
    // Allow the awaited handler to resolve.
    await new Promise((r) => setImmediate(r));

    expect(rec.acked).toBe(1);
    expect(rec.publishedToRetry).toHaveLength(0);
    expect(rec.sentToDlq).toHaveLength(0);
  });
});

describe("EventConsumer — AC5: nack + retry × 3 → DLQ", () => {
  it("first 2 throws republish to crm.events.retry with x-attempts incremented; 3rd lands in DLQ", async () => {
    const consumer = new EventConsumer({
      name: "test-retry",
      bindings: ["invoice.*"],
      handler: async () => {
        throw new Error("boom");
      },
    });
    await consumer.start();
    const consumeCb = channel.consume.mock.calls[0]![1] as (m: object | null) => void;

    // Attempt 1 (incoming x-attempts=0 → handler bumps to 1, republish to retry)
    consumeCb(makeMessage({ tenantId: "t" }, 0));
    await new Promise((r) => setImmediate(r));

    // Attempt 2 (incoming x-attempts=1 → bump to 2, republish)
    consumeCb(makeMessage({ tenantId: "t" }, 1));
    await new Promise((r) => setImmediate(r));

    // Attempt 3 (incoming x-attempts=2 → bump to 3, route to DLQ)
    consumeCb(makeMessage({ tenantId: "t" }, 2));
    await new Promise((r) => setImmediate(r));

    expect(rec.publishedToRetry).toHaveLength(2);
    expect(rec.publishedToRetry[0]!.headers["x-attempts"]).toBe("1");
    expect(rec.publishedToRetry[1]!.headers["x-attempts"]).toBe("2");
    expect(rec.publishedToRetry[0]!.routingKey).toBe("q.test-retry.main");

    expect(rec.sentToDlq).toHaveLength(1);
    expect(rec.sentToDlq[0]!.queue).toBe("q.test-retry.dlq");
    expect(rec.sentToDlq[0]!.headers["x-attempts"]).toBe("3");
    expect(rec.sentToDlq[0]!.headers["x-last-error"]).toBe("boom");
    expect(rec.sentToDlq[0]!.headers["x-consumer"]).toBe("test-retry");

    // All 3 messages are ack'd off the main queue (we don't requeue;
    // republish-to-retry-exchange + DLQ-direct-publish do the work).
    expect(rec.acked).toBe(3);
    expect(rec.nacked).toBe(0);
  });

  it("invalid JSON payload → straight to DLQ (retrying won't fix bad bytes)", async () => {
    const consumer = new EventConsumer({
      name: "test-badjson",
      bindings: ["invoice.*"],
      handler: async () => undefined,
    });
    await consumer.start();
    const consumeCb = channel.consume.mock.calls[0]![1] as (m: object | null) => void;

    consumeCb({
      fields: { routingKey: "invoice.sent", deliveryTag: 1, redelivered: false, exchange: "crm.events" },
      properties: { messageId: "x", contentType: "application/json", headers: {} },
      content: Buffer.from("not-json"),
    });
    await new Promise((r) => setImmediate(r));

    expect(rec.sentToDlq).toHaveLength(1);
    expect(rec.publishedToRetry).toHaveLength(0);
    expect(rec.acked).toBe(1);
    expect(String(rec.sentToDlq[0]!.headers["x-last-error"])).toMatch(/invalid json/);
  });
});
