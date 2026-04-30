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
  EMAIL_SEND: "email.send",
  /** Story 13.1+13.2 — money-arrived event; consumers fan out notifications. */
  PAYMENT_RECEIVED: "payment.received",
} as const;

export type RoutingKey = (typeof ROUTING_KEYS)[keyof typeof ROUTING_KEYS];

export interface InvoiceSentPayload {
  tenantId: string;
  invoiceId: string;
  invoiceNumber: string;
  customerEmail: string | null;
  sentAt: string; // ISO8601
}

/**
 * Story 13.1+13.2 — payload for `payment.received` events.
 * `invoiceTotalCents` is a string (BigInt → string for JSON wire format —
 * matches the convention in `EmailSendPayload`).
 */
export interface PaymentReceivedPayload {
  tenantId: string;
  paymentId: string;
  invoiceId: string;
  invoiceNumber: string;
  invoiceTotalCents: string;
  invoiceCurrency: string;
  customerName: string | null;
  paidAt: string; // ISO8601
}

/**
 * Story 11.4 — payload for `email.send` events. The producer (every
 * `emailService().enqueue(...)` call site) writes one of these to
 * `event_outbox`; the EmailConsumer dispatches to the configured
 * EmailTransport.
 *
 * `attachments` carries already-rendered binary attachments (base64) — used
 * for cases where the producer has the bytes to hand. `renderInvoicePdfId`
 * tells the consumer to render the invoice PDF on its own time + attach it
 * before sending — used for invoice-sent so the producer doesn't pay the
 * 200–500ms render cost on the request path.
 */
export interface EmailSendPayload {
  template: string;
  to: string;
  payload: Record<string, unknown>;
  attachments?: Array<{
    filename: string;
    contentBase64: string;
    contentType: string;
  }> | null;
  renderInvoicePdfId?: string | null;
}

export interface EventEnvelope<T = unknown> {
  routingKey: string;
  payload: T;
  attempts: number;
  eventId: string;
}
