import { rawPrisma } from "../db-escape.js";

/**
 * Story 11.1+11.2+11.3 — write events to `event_outbox` inside the caller's
 * DB transaction. The poller is what publishes to the broker; this method
 * never touches RabbitMQ. AC4 ("publish failure → row stays PENDING") falls
 * out of the outbox pattern: if the broker is down when the poller runs,
 * the row simply isn't marked PUBLISHED yet.
 *
 * The `client` opt is the caller's tx — passing it keeps the outbox row
 * atomic with the business write. Omitting it falls back to `rawPrisma()`
 * (fire-and-forget paths only). Mirrors the EmailService.enqueue contract.
 */

type AnyClient = {
  eventOutbox: { create: (args: unknown) => Promise<unknown> };
};

export interface PublishOptions {
  client?: AnyClient;
  /** Override the default 12-attempt budget. */
  maxAttempts?: number;
}

export interface EventPublisher {
  publish(
    routingKey: string,
    payload: Record<string, unknown>,
    opts?: PublishOptions,
  ): Promise<{ id: string }>;
}

class OutboxEventPublisher implements EventPublisher {
  async publish(
    routingKey: string,
    payload: Record<string, unknown>,
    opts: PublishOptions = {},
  ): Promise<{ id: string }> {
    const client = opts.client ?? (rawPrisma() as unknown as AnyClient);
    const row = (await client.eventOutbox.create({
      data: {
        routingKey,
        payload,
        maxAttempts: opts.maxAttempts ?? 12,
      },
    })) as { id: string };
    return { id: row.id };
  }
}

let _instance: EventPublisher | null = null;
export function eventPublisher(): EventPublisher {
  if (!_instance) _instance = new OutboxEventPublisher();
  return _instance;
}
export function setEventPublisher(p: EventPublisher): void {
  _instance = p;
}
