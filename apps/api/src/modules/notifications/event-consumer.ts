// Story 13.1+13.2 — single notification consumer subscribed to every
// event that should produce notifications. Today: `payment.received`.
// Future: bind additional routing keys (`invoice.overdue`, `lead.assigned`,
// etc.) and dispatch each one to its own per-event handler below. One
// consumer = one queue = one DLQ to babysit.

import { logger } from "../../shared/logger.js";
import { EventConsumer } from "../../shared/events/EventConsumer.js";
import {
  ROUTING_KEYS,
  type PaymentReceivedPayload,
} from "../../shared/events/types.js";
import * as notificationsService from "./service.js";

type AnyPayload = PaymentReceivedPayload & Record<string, unknown>;

async function handle(ev: {
  routingKey: string;
  payload: AnyPayload;
  eventId: string;
}): Promise<void> {
  switch (ev.routingKey) {
    case ROUTING_KEYS.PAYMENT_RECEIVED: {
      const p = ev.payload;
      // Validate the minimum fields the dispatcher needs. Bad payloads
      // throw → broker retries → eventually DLQ for inspection.
      if (
        !p ||
        typeof p.tenantId !== "string" ||
        typeof p.invoiceId !== "string" ||
        typeof p.invoiceNumber !== "string" ||
        typeof p.invoiceTotalCents !== "string" ||
        typeof p.invoiceCurrency !== "string"
      ) {
        throw new Error("payment.received payload missing required fields");
      }
      await notificationsService.dispatchInvoicePaid(
        p as PaymentReceivedPayload,
        ev.eventId,
      );
      return;
    }
    default:
      // Pattern bindings may match keys we haven't wired a handler for yet.
      // Don't throw (that DLQs them). Log + ack via clean return.
      logger.info(
        { routingKey: ev.routingKey },
        "notification-fanout: no handler for routing key (no-op)",
      );
      return;
  }
}

export const notificationFanoutConsumer = new EventConsumer<AnyPayload>({
  name: "notification-fanout",
  // Future: add `invoice.overdue`, `lead.assigned`, etc. as additional
  // bindings under the same queue.
  bindings: [ROUTING_KEYS.PAYMENT_RECEIVED],
  handler: handle,
});
