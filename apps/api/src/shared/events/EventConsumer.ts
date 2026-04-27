import type { Channel, ConsumeMessage } from "amqplib";
import { logger } from "../logger.js";
import { rabbitConnection } from "./RabbitConnection.js";
import {
  EVENT_EXCHANGE,
  MAX_DELIVERY_ATTEMPTS,
  RETRY_EXCHANGE,
  RETRY_TTL_MS,
  dlqName,
  mainQueueName,
  registerConsumer,
  retryQueueName,
} from "./topology.js";
import type { EventEnvelope } from "./types.js";

/**
 * Story 11.1+11.2+11.3 — base class for typed RabbitMQ consumers.
 *
 * On `start()` asserts:
 *  - q.<name>.main  (durable, dlx=crm.events.retry)
 *  - q.<name>.retry (durable, ttl=30s, dlx=crm.events back to main)
 *  - q.<name>.dlq   (durable, no auto-binding)
 *
 * Then binds main to crm.events with each binding pattern, and retry to
 * crm.events.retry with the main queue's name as the routing key target —
 * so TTL expiry on the retry queue routes messages back to main automatically.
 *
 * On message receive: parse JSON, run handler. On success → ack. On throw:
 * read `x-attempts` header, increment. If <MAX, republish to crm.events.retry
 * with the bumped header (broker-managed 30s wait, then redeliver to main).
 * If >=MAX, publish a DLQ envelope (`{ payload, lastError, attempts, ... }`)
 * with `x-last-error` header set, then ack the original.
 *
 * Why republish-to-retry-exchange instead of `nack(requeue: true)`: requeue
 * puts the message at the head of the same queue, which a fast-failing
 * consumer redelivers instantly — pure CPU burn. The retry queue's TTL gives
 * the underlying issue (DB blip, transient API failure) a real 30s window.
 */

export interface ConsumerOptions<T> {
  name: string;
  bindings: string[];
  handler: (ev: EventEnvelope<T>) => Promise<void>;
  /** Override the 3-attempt budget (default: MAX_DELIVERY_ATTEMPTS). */
  maxAttempts?: number;
}

export class EventConsumer<T = unknown> {
  private channel: Channel | null = null;
  private consumerTag: string | null = null;
  private started = false;
  private readonly maxAttempts: number;

  constructor(private readonly opts: ConsumerOptions<T>) {
    this.maxAttempts = opts.maxAttempts ?? MAX_DELIVERY_ATTEMPTS;
  }

  async start(): Promise<void> {
    if (this.started) return;
    if (!rabbitConnection.isReady()) {
      // Re-attach when the connection comes back. The connect path fires
      // ready listeners after re-asserting topology, so we just retry start.
      rabbitConnection.onReady(() => {
        this.started = false;
        void this.start();
      });
      return;
    }

    const ch = rabbitConnection.getConsumerChannel();
    const main = mainQueueName(this.opts.name);
    const retry = retryQueueName(this.opts.name);
    const dlq = dlqName(this.opts.name);

    await ch.assertQueue(main, {
      durable: true,
      arguments: {
        "x-dead-letter-exchange": RETRY_EXCHANGE,
      },
    });
    await ch.assertQueue(retry, {
      durable: true,
      arguments: {
        "x-message-ttl": RETRY_TTL_MS,
        "x-dead-letter-exchange": EVENT_EXCHANGE,
        "x-dead-letter-routing-key": main,
      },
    });
    await ch.assertQueue(dlq, { durable: true });

    for (const pattern of this.opts.bindings) {
      await ch.bindQueue(main, EVENT_EXCHANGE, pattern);
    }
    // Retry queue listens for messages routed with our main queue's name as
    // the routing key — that's how the publisher (us, on retry hop) sends it.
    await ch.bindQueue(retry, RETRY_EXCHANGE, main);

    const { consumerTag } = await ch.consume(
      main,
      (msg) => {
        if (msg) void this.handle(msg);
      },
      { noAck: false },
    );

    this.channel = ch;
    this.consumerTag = consumerTag;
    this.started = true;
    registerConsumer(this.opts.name);
    logger.info(
      { name: this.opts.name, bindings: this.opts.bindings },
      "event consumer started",
    );
  }

  async stop(): Promise<void> {
    if (this.channel && this.consumerTag) {
      try {
        await this.channel.cancel(this.consumerTag);
      } catch {
        // already torn down by connection close
      }
    }
    this.channel = null;
    this.consumerTag = null;
    this.started = false;
  }

  private async handle(msg: ConsumeMessage): Promise<void> {
    if (!this.channel) return;
    const ch = this.channel;
    const headers = (msg.properties.headers ?? {}) as Record<string, unknown>;
    const prevAttempts = parseInt(String(headers["x-attempts"] ?? "0"), 10);
    const attempts = (Number.isFinite(prevAttempts) ? prevAttempts : 0) + 1;
    const eventId = String(headers["x-event-id"] ?? msg.properties.messageId ?? "");
    const routingKey = msg.fields.routingKey;

    let payload: T;
    try {
      payload = JSON.parse(msg.content.toString("utf8")) as T;
    } catch (err) {
      // Bad JSON — straight to DLQ; retrying won't fix bytes on the wire.
      await this.publishDlq(ch, msg, "invalid json: " + (err as Error).message, attempts);
      ch.ack(msg);
      return;
    }

    const envelope: EventEnvelope<T> = {
      routingKey,
      payload,
      attempts,
      eventId,
    };

    try {
      await this.opts.handler(envelope);
      ch.ack(msg);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      if (attempts >= this.maxAttempts) {
        await this.publishDlq(ch, msg, message, attempts);
        ch.ack(msg);
        logger.warn(
          {
            name: this.opts.name,
            routingKey,
            eventId,
            attempts,
            err: message,
          },
          "event consumer exhausted retries; routed to DLQ",
        );
      } else {
        // Republish to retry exchange with bumped attempts header. The retry
        // queue's TTL will DLX it back to main after RETRY_TTL_MS.
        const main = mainQueueName(this.opts.name);
        ch.publish(RETRY_EXCHANGE, main, msg.content, {
          persistent: true,
          contentType: msg.properties.contentType,
          messageId: msg.properties.messageId,
          headers: {
            ...headers,
            "x-attempts": String(attempts),
          },
        });
        ch.ack(msg);
        logger.info(
          {
            name: this.opts.name,
            routingKey,
            eventId,
            attempts,
            err: message,
          },
          "event consumer threw; routed to retry queue",
        );
      }
    }
  }

  private async publishDlq(
    ch: Channel,
    msg: ConsumeMessage,
    lastError: string,
    attempts: number,
  ): Promise<void> {
    const dlq = dlqName(this.opts.name);
    const headers = (msg.properties.headers ?? {}) as Record<string, unknown>;
    ch.sendToQueue(dlq, msg.content, {
      persistent: true,
      contentType: msg.properties.contentType,
      messageId: msg.properties.messageId,
      headers: {
        ...headers,
        "x-attempts": String(attempts),
        "x-last-error": lastError.slice(0, 1000),
        "x-original-routing-key": msg.fields.routingKey,
        "x-last-attempt-at": new Date().toISOString(),
        "x-consumer": this.opts.name,
      },
    });
  }
}
