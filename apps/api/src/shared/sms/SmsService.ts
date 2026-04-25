import type { TemplateName, TemplatePayload } from "./templates.js";
import { rawPrisma } from "../db-escape.js";

/**
 * SmsService — the abstraction every caller talks to (Story 9.3). Mirror of
 * EmailService.
 *
 * Only P1 implementation is `OutboxSmsService`: each `enqueue()` writes one
 * `sms_outbox` row and returns synchronously. The `SmsWorker` poller picks up
 * rows on a 2s interval, hands them to `SmsTransport.send()` (which routes
 * +91 → MSG91, else → Twilio with a warn log), and absorbs failures (logged
 * at `warn`, retried with exponential backoff 30s→1h, marked `FAILED` after
 * `maxAttempts` with `error` log).
 *
 * The `SmsService` interface is the seam if we ever need synchronous fail-fast
 * semantics — swap via `setSmsService()` to a sync adapter that throws out of
 * `enqueue()` (no consumer needs that today).
 */

/**
 * Loose Prisma-client shape that the outbox writer needs. The extended client,
 * the raw client, and an interactive `tx` client all expose `smsOutbox.create`
 * with the same surface — using `unknown` here lets callers pass whichever
 * they already have without TS gymnastics across the extension boundary.
 */
type AnyClient = { smsOutbox: { create: (args: unknown) => Promise<unknown> } };

type EnqueueOpts = {
  /**
   * Prisma client or active transaction the outbox row should be written
   * through. Pass the caller's `tx` to keep the SMS enqueue inside the same
   * unit of work as the business write — that's the whole point of the
   * transactional outbox: row appears iff the business state commits.
   *
   * Omit to fall back to `rawPrisma()` (use only for fire-and-forget paths
   * with no surrounding transaction).
   */
  client?: AnyClient;
  /** Optional override for retry budget. Defaults to 5. */
  maxAttempts?: number;
};

export interface SmsService {
  enqueue<T extends TemplateName>(
    template: T,
    to: string,
    payload: TemplatePayload<T>,
    opts?: EnqueueOpts,
  ): Promise<{ id: string }>;
}

class OutboxSmsService implements SmsService {
  async enqueue<T extends TemplateName>(
    template: T,
    to: string,
    payload: TemplatePayload<T>,
    opts: EnqueueOpts = {},
  ): Promise<{ id: string }> {
    const client = opts.client ?? (rawPrisma() as unknown as AnyClient);
    const row = (await client.smsOutbox.create({
      data: {
        template,
        toAddress: to,
        payload: payload as unknown as Record<string, unknown>,
        maxAttempts: opts.maxAttempts ?? 5,
      },
    })) as { id: string };
    return { id: row.id };
  }
}

let _instance: SmsService | null = null;

export function smsService(): SmsService {
  if (_instance) return _instance;
  _instance = new OutboxSmsService();
  return _instance;
}

export function setSmsService(svc: SmsService): void {
  _instance = svc;
}
