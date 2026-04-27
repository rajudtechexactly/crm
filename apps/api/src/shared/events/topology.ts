/**
 * Story 11.1+11.2+11.3 — RabbitMQ topology constants & naming helpers.
 *
 * One source of truth: the publisher, consumers, and the DLQ admin endpoint
 * all derive queue/exchange names from here so a rename never desyncs.
 *
 * Layout:
 *  - `crm.events`       (topic, durable) — main bus; producers publish here.
 *  - `crm.events.retry` (topic, durable) — delayed-retry bus; per-consumer
 *    retry queues bind here. The retry queue's TTL + DLX-back-to-main is what
 *    makes "wait 30s, then redeliver" broker-managed (no Node setTimeout).
 *
 * Per consumer we assert three queues:
 *  1. `q.<name>.main`  — bound to crm.events with the consumer's patterns.
 *                        DLX = crm.events.retry, DLRK = same routing key.
 *  2. `q.<name>.retry` — bound to crm.events.retry with `q.<name>.main`.
 *                        TTL=30s, DLX=crm.events, DLRK=q.<name>.main.
 *                        TTL expiry pushes the message back to main.
 *  3. `q.<name>.dlq`   — manually published to by EventConsumer after 3
 *                        failures. No auto-binding; message + last error
 *                        envelope is what the admin DLQ page reads.
 */

export const EVENT_EXCHANGE = "crm.events";
export const RETRY_EXCHANGE = "crm.events.retry";
export const RETRY_TTL_MS = 30_000;
export const MAX_DELIVERY_ATTEMPTS = 3;

export function mainQueueName(consumerName: string): string {
  return `q.${consumerName}.main`;
}

export function retryQueueName(consumerName: string): string {
  return `q.${consumerName}.retry`;
}

export function dlqName(consumerName: string): string {
  return `q.${consumerName}.dlq`;
}

/**
 * Names of queues that DON'T receive direct exchange-bindings — published to
 * by the consumer's own logic (DLQ) or read from by admin tooling. Used by
 * the DLQ admin endpoint to enumerate registered consumers' DLQs.
 */
const _registeredConsumers = new Set<string>();

export function registerConsumer(name: string): void {
  _registeredConsumers.add(name);
}

export function unregisterConsumer(name: string): void {
  _registeredConsumers.delete(name);
}

export function listRegisteredConsumers(): string[] {
  return Array.from(_registeredConsumers).sort();
}

export function clearRegisteredConsumers(): void {
  _registeredConsumers.clear();
}
