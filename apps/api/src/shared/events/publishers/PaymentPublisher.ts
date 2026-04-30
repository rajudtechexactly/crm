import {
  eventPublisher,
  type PublishOptions,
} from "../EventPublisher.js";
import { ROUTING_KEYS, type PaymentReceivedPayload } from "../types.js";

/**
 * Story 13.1+13.2 — typed publisher shim for payment events. Mirrors the
 * `invoicePublisher` pattern from Story 11. A typo in the routing key would
 * be caught at compile time via `ROUTING_KEYS.PAYMENT_RECEIVED`.
 */
export const paymentPublisher = {
  async paymentReceived(
    payload: PaymentReceivedPayload,
    opts?: PublishOptions,
  ): Promise<{ id: string }> {
    return eventPublisher().publish(
      ROUTING_KEYS.PAYMENT_RECEIVED,
      payload as unknown as Record<string, unknown>,
      opts,
    );
  },
};
