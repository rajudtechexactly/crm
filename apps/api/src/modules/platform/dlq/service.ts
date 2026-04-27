import type { DlqMessage } from "@crm/shared-types";
import { rabbitConnection } from "../../../shared/events/RabbitConnection.js";
import {
  dlqName,
  listRegisteredConsumers,
} from "../../../shared/events/topology.js";
import { logger } from "../../../shared/logger.js";

/**
 * Story 11.1+11.2+11.3 — read DLQ messages cross-consumer for the admin view.
 *
 * Read-only by design: we use `channel.get(noAck: false)` so the broker hands
 * us the message but expects an ack/nack. We `nack(requeue: true)` on every
 * read so messages immediately return to the queue head — admin browsing
 * NEVER drains the DLQ. A separate retry endpoint (out of scope this story)
 * would be the way to actually re-process a DLQ message.
 *
 * Returns at most `limit` messages spread across all registered consumers'
 * DLQs. If rabbit is down, returns an empty array (the admin sees an empty
 * DLQ which is honest given we can't read it).
 */

const DEFAULT_LIMIT = 50;

export async function listDlqMessages(
  limit: number = DEFAULT_LIMIT,
): Promise<DlqMessage[]> {
  if (!rabbitConnection.isReady()) {
    logger.warn({}, "DLQ list requested while rabbit not ready");
    return [];
  }
  const channel = rabbitConnection.getConsumerChannel();
  const out: DlqMessage[] = [];
  const consumers = listRegisteredConsumers();

  for (const consumer of consumers) {
    if (out.length >= limit) break;
    const queue = dlqName(consumer);
    // Each iteration: peek one message. nack(requeue:true) puts it back at
    // the queue head so the count is preserved. Do this at most `limit` times
    // per consumer (defense against runaway loops if the queue is huge).
    let perConsumerCap = limit - out.length;
    while (perConsumerCap > 0 && out.length < limit) {
      const msg = await channel.get(queue, { noAck: false });
      if (!msg) break; // queue empty
      const headers = (msg.properties.headers ?? {}) as Record<string, unknown>;
      let payload: unknown = null;
      try {
        payload = JSON.parse(msg.content.toString("utf8"));
      } catch {
        payload = msg.content.toString("base64");
      }
      out.push({
        consumer,
        eventId:
          (headers["x-event-id"] as string) ??
          msg.properties.messageId ??
          null,
        routingKey:
          (headers["x-original-routing-key"] as string) ??
          msg.fields.routingKey,
        attempts: parseInt(String(headers["x-attempts"] ?? "0"), 10),
        lastError: (headers["x-last-error"] as string) ?? null,
        lastAttemptAt: (headers["x-last-attempt-at"] as string) ?? null,
        payload,
      });
      // Put it back at the head — read-only browsing.
      channel.nack(msg, false, true);
      perConsumerCap--;
    }
  }

  return out;
}
