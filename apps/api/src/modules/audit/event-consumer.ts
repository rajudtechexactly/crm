import { rawPrisma } from "../../shared/db-escape.js";
import { logger } from "../../shared/logger.js";
import { EventConsumer } from "../../shared/events/EventConsumer.js";
import { ROUTING_KEYS, type InvoiceSentPayload } from "../../shared/events/types.js";

/**
 * Story 11.1+11.2+11.3 — first real consumer wired against the bus.
 *
 * Subscribes to `invoice.*` and writes a parallel `audit_log` row tagged
 * `via: 'event'` in the diff JSON. The existing inline `auditService.record`
 * call inside `invoices/service.ts::send` stays put during the migration
 * window — this consumer's row is intentional duplication so we can verify
 * the event path produces equivalent audit data before flipping it to be
 * authoritative (follow-up story).
 *
 * Cross-tenant: the consumer reads `payload.tenantId` from the event and
 * uses `rawPrisma()` (no tenant ALS) to write the audit row. Tenant scoping
 * is preserved because we set `tenantId` explicitly on the row.
 *
 * Forced-throw smoke test: setting AUDIT_EVENT_CONSUMER_FORCE_THROW=1 makes
 * every handle throw. Lets you exercise AC5 (retry × 3 → DLQ) end-to-end
 * without editing code.
 */

type Payload = InvoiceSentPayload & { _routingKey?: string };

async function handle(ev: { routingKey: string; payload: Payload }): Promise<void> {
  if (process.env.AUDIT_EVENT_CONSUMER_FORCE_THROW === "1") {
    throw new Error("forced throw via AUDIT_EVENT_CONSUMER_FORCE_THROW");
  }
  if (ev.routingKey !== ROUTING_KEYS.INVOICE_SENT) {
    // Pattern matches `invoice.*` so future events land here too — ignore
    // the ones we don't have a handler for yet (don't ack-throw, that would
    // DLQ them; just no-op so the message gets ack'd).
    logger.info(
      { routingKey: ev.routingKey },
      "audit-events: no handler for routing key (no-op)",
    );
    return;
  }
  const { tenantId, invoiceId } = ev.payload;
  if (!tenantId || !invoiceId) {
    throw new Error("invoice.sent payload missing tenantId or invoiceId");
  }
  await rawPrisma().auditLog.create({
    data: {
      tenantId,
      actorUserId: null,
      actorRole: null,
      action: "SENT",
      entityType: "INVOICE",
      entityId: invoiceId,
      diff: { via: "event" } as never,
      metadata: {
        eventRoutingKey: ev.routingKey,
        invoiceNumber: ev.payload.invoiceNumber,
      } as never,
    } as never,
  });
}

export const auditEventConsumer = new EventConsumer<Payload>({
  name: "audit-events",
  bindings: ["invoice.*"],
  handler: handle,
});
