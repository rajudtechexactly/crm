import {
  eventPublisher,
  type PublishOptions,
} from "../EventPublisher.js";
import { ROUTING_KEYS, type InvoiceSentPayload } from "../types.js";

/**
 * Story 11.1+11.2+11.3 — typed publisher shim for invoice events. Callers
 * use this instead of the raw `eventPublisher()` so a routing-key typo can't
 * silently route to the void.
 */
export const invoicePublisher = {
  async invoiceSent(
    payload: InvoiceSentPayload,
    opts?: PublishOptions,
  ): Promise<{ id: string }> {
    return eventPublisher().publish(
      ROUTING_KEYS.INVOICE_SENT,
      payload as unknown as Record<string, unknown>,
      opts,
    );
  },
};
