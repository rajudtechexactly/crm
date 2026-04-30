import type { TemplateName, TemplatePayload } from "./templates.js";
import { rawPrisma } from "../db-escape.js";
import { emailTransport } from "./EmailTransport.js";
import { ROUTING_KEYS, type EmailSendPayload } from "../events/types.js";

/**
 * EmailService — the abstraction every caller talks to.
 *
 * P1 (Story 9.1):
 *   `OutboxEmailService` writes to `email_outbox`; in-process `EmailWorker`
 *   polls + delivers via `EmailTransport`.
 *
 * P3 (Story 11.4 — current):
 *   `OutboxEmailService` writes to `event_outbox` with routing_key
 *   `email.send`. The `EventOutboxPoller` from 11.1+11.2+11.3 publishes to
 *   the broker; the new `EmailConsumer` (`email-sender`) drains and calls
 *   `EmailTransport.send()`. Producer interface unchanged so every existing
 *   call site is zero-touch.
 *
 * Tests (`SyncEmailService`):
 *   Calls `emailTransport().send()` synchronously inside `enqueue()` so the
 *   ~15 existing tests that assert `memoryTransport.sent.length === 1` keep
 *   working without any per-test plumbing. Installed via `setEmailService`
 *   in `apps/api/src/test/setup.ts::beforeAll`.
 */

/**
 * Loose Prisma-client shape that the outbox writer needs. The extended
 * client, the raw client, and an interactive `tx` client all expose
 * `eventOutbox.create` with the same surface — `unknown` lets callers pass
 * whichever they already have without TS gymnastics across the extension
 * boundary.
 */
type AnyClient = {
  eventOutbox: { create: (args: unknown) => Promise<unknown> };
};

/**
 * Attachments persisted on the event payload (base64 to fit JSONB cleanly).
 * The consumer decodes back to a Buffer before handing off to the transport.
 */
export type OutboxAttachment = {
  filename: string;
  contentBase64: string;
  contentType: string;
};

type EnqueueOpts = {
  /**
   * Prisma client or active transaction the outbox row should be written
   * through. Pass the caller's `tx` to keep the email enqueue inside the
   * same unit of work as the business write — the whole point of the
   * transactional outbox: row appears iff the business state commits.
   *
   * Omit to fall back to `rawPrisma()` (use only for fire-and-forget paths
   * with no surrounding transaction).
   */
  client?: AnyClient;
  /** Optional override for retry budget. Defaults to 5. */
  maxAttempts?: number;
  /**
   * Optional file attachments. Producers that already have the bytes
   * (small PDFs, CSV exports) base64 them here so retries always re-send
   * the same content.
   */
  attachments?: OutboxAttachment[];
  /**
   * Story 11.4 — defer PDF render to the consumer. When set, the consumer
   * loads the invoice + tenant + renders the PDF and attaches it before
   * sending. Used by invoice send so the producer doesn't pay the
   * 200–500ms render on the request path.
   */
  renderInvoicePdfId?: string;
  /**
   * Story 13.1+13.2 — idempotency key. The notification consumer can be
   * replayed by the broker (at-least-once); without a dedupe key, a retry
   * would create a second outbox row → a second email. The DB has a
   * unique index on `event_outbox.dedupe_key`. On a duplicate insert we
   * silently treat it as success (the original row is already in the
   * pipeline). NULL or omitted for legacy producers.
   */
  dedupeKey?: string;
};

export interface EmailService {
  enqueue<T extends TemplateName>(
    template: T,
    to: string,
    payload: TemplatePayload<T>,
    opts?: EnqueueOpts,
  ): Promise<{ id: string }>;
}

class OutboxEmailService implements EmailService {
  async enqueue<T extends TemplateName>(
    template: T,
    to: string,
    payload: TemplatePayload<T>,
    opts: EnqueueOpts = {},
  ): Promise<{ id: string }> {
    const client = opts.client ?? (rawPrisma() as unknown as AnyClient);
    const eventPayload: EmailSendPayload = {
      template,
      to,
      payload: payload as unknown as Record<string, unknown>,
      attachments: opts.attachments ?? null,
      renderInvoicePdfId: opts.renderInvoicePdfId ?? null,
    };
    try {
      const row = (await client.eventOutbox.create({
        data: {
          routingKey: ROUTING_KEYS.EMAIL_SEND,
          payload: eventPayload as unknown as Record<string, unknown>,
          maxAttempts: opts.maxAttempts ?? 5,
          ...(opts.dedupeKey ? { dedupeKey: opts.dedupeKey } : {}),
        },
      })) as { id: string };
      return { id: row.id };
    } catch (err) {
      // Story 13.1+13.2 — unique-violation on dedupe_key means the same
      // event was already enqueued (broker replay). Treat as success so
      // the consumer's retry loop terminates cleanly.
      if (
        opts.dedupeKey &&
        err &&
        typeof err === "object" &&
        (err as { code?: string }).code === "P2002"
      ) {
        return { id: "deduped" };
      }
      throw err;
    }
  }
}

/**
 * Story 11.4 — test-only email service that bypasses the bus and calls the
 * configured EmailTransport synchronously. Installed by the test harness in
 * `beforeAll` so the existing 15+ tests asserting `memoryTransport.sent`
 * keep working unchanged. The new event-bus path gets dedicated coverage
 * via `email-service.test.ts` + `email-consumer.test.ts`.
 */
export class SyncEmailService implements EmailService {
  async enqueue<T extends TemplateName>(
    template: T,
    to: string,
    payload: TemplatePayload<T>,
    opts: EnqueueOpts = {},
  ): Promise<{ id: string }> {
    const decoded = opts.attachments?.map((a) => ({
      filename: a.filename,
      contentType: a.contentType,
      content: Buffer.from(a.contentBase64, "base64"),
    }));
    await emailTransport().send(
      template,
      to,
      payload,
      decoded ? { attachments: decoded } : undefined,
    );
    return { id: "sync" };
  }
}

let _instance: EmailService | null = null;

export function emailService(): EmailService {
  if (_instance) return _instance;
  _instance = new OutboxEmailService();
  return _instance;
}

export function setEmailService(svc: EmailService): void {
  _instance = svc;
}
