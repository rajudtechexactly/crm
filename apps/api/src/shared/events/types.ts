/**
 * Story 11.1+11.2+11.3 — typed event payloads per routing key.
 *
 * Adding a new event = (1) add a routing-key constant, (2) add the payload
 * shape here, (3) add a typed publisher shim in `publishers/`. The
 * EventPublisher itself stays untyped (string routing key + JSON payload) —
 * the typed shims are the API surface callers use.
 */

export const ROUTING_KEYS = {
  INVOICE_SENT: "invoice.sent",
} as const;

export type RoutingKey = (typeof ROUTING_KEYS)[keyof typeof ROUTING_KEYS];

export interface InvoiceSentPayload {
  tenantId: string;
  invoiceId: string;
  invoiceNumber: string;
  customerEmail: string | null;
  sentAt: string; // ISO8601
}

export interface EventEnvelope<T = unknown> {
  routingKey: string;
  payload: T;
  attempts: number;
  eventId: string;
}
