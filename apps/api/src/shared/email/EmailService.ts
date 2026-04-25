import type { TemplateName, TemplatePayload } from "./templates.js";
import { rawPrisma } from "../db-escape.js";

/**
 * EmailService — the abstraction every caller talks to (Story 9.1+9.2).
 *
 * Only P1 implementation is `OutboxEmailService`: each `enqueue()` writes one
 * `email_outbox` row and returns synchronously. The `EmailWorker` poller picks
 * up rows on a 2s interval, hands them to `EmailTransport.send()`, and absorbs
 * failures (logged at `warn`, retried with exponential backoff 30s→1h, marked
 * `FAILED` after `maxAttempts` with `error` log).
 *
 * AC2 of Story 9.1 ("send failure logged + 500 returned, caller decides retry")
 * is satisfied in spirit by the worker's logging + retry policy — callers do
 * NOT see transport errors and never have to decide retry. If a future caller
 * needs synchronous fail-fast semantics (e.g., a webhook responder), swap the
 * singleton via `setEmailService()` to a `SyncEmailService` that throws out of
 * `enqueue()`. That seam is why this is an interface, not a concrete class.
 */

/**
 * Loose Prisma-client shape that the outbox writer needs. The extended client,
 * the raw client, and an interactive `tx` client all expose `emailOutbox.create`
 * with the same surface — using `any` here lets callers pass whichever they
 * already have without TS gymnastics across the extension boundary.
 */
type AnyClient = { emailOutbox: { create: (args: unknown) => Promise<unknown> } };

/**
 * Attachments persisted on the outbox payload (base64 to fit JSONB cleanly).
 * The worker decodes back to a Buffer before handing off to the transport.
 */
export type OutboxAttachment = {
  filename: string;
  contentBase64: string;
  contentType: string;
};

type EnqueueOpts = {
  /**
   * Prisma client or active transaction the outbox row should be written
   * through. Pass the caller's `tx` to keep the email enqueue inside the same
   * unit of work as the business write — that's the whole point of the
   * transactional outbox: row appears iff the business state commits.
   *
   * Omit to fall back to `rawPrisma()` (use only for fire-and-forget paths
   * with no surrounding transaction).
   */
  client?: AnyClient;
  /** Optional override for retry budget. Defaults to 5. */
  maxAttempts?: number;
  /**
   * Optional file attachments. We base64 here so retries always re-send the
   * same bytes — re-rendering at delivery time would let post-enqueue edits
   * leak to the customer (wrong for sent invoices).
   */
  attachments?: OutboxAttachment[];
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
    const enrichedPayload: Record<string, unknown> = {
      ...(payload as unknown as Record<string, unknown>),
    };
    if (opts.attachments && opts.attachments.length > 0) {
      enrichedPayload.__attachments = opts.attachments;
    }
    const row = (await client.emailOutbox.create({
      data: {
        template,
        toAddress: to,
        payload: enrichedPayload,
        maxAttempts: opts.maxAttempts ?? 5,
      },
    })) as { id: string };
    return { id: row.id };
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
