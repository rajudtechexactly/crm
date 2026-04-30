// Story 13.1+13.2 — test-only helper. The payment service no longer creates
// notifications synchronously; it publishes a `payment.received` event to
// the outbox. In tests we don't run the broker + outbox poller + consumer
// loop, so this helper drains pending `payment.received` rows and invokes
// the dispatcher directly, simulating what the consumer would do in prod.
//
// Mark rows PUBLISHED after dispatching so a second flush is a no-op.

import { rawPrisma } from "../../shared/db-escape.js";
import { ROUTING_KEYS, type PaymentReceivedPayload } from "../../shared/events/types.js";
import * as service from "./service.js";

export async function flushPaymentReceivedEvents(): Promise<number> {
  const rows = await rawPrisma().eventOutbox.findMany({
    where: {
      routingKey: ROUTING_KEYS.PAYMENT_RECEIVED,
      publishedAt: null,
    },
    orderBy: { createdAt: "asc" },
  });
  for (const row of rows) {
    await service.dispatchInvoicePaid(
      row.payload as unknown as PaymentReceivedPayload,
      row.id,
    );
    await rawPrisma().eventOutbox.update({
      where: { id: row.id },
      data: { publishedAt: new Date(), status: "PUBLISHED" },
    });
  }
  return rows.length;
}
