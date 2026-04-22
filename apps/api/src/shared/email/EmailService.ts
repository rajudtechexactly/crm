import type { TemplateName, TemplatePayload } from "./templates.js";
import { rawPrisma } from "../db-escape.js";

/**
 * Loose Prisma-client shape that the outbox writer needs. The extended client,
 * the raw client, and an interactive `tx` client all expose `emailOutbox.create`
 * with the same surface — using `any` here lets callers pass whichever they
 * already have without TS gymnastics across the extension boundary.
 */
type AnyClient = { emailOutbox: { create: (args: unknown) => Promise<unknown> } };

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
    const row = (await client.emailOutbox.create({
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

let _instance: EmailService | null = null;

export function emailService(): EmailService {
  if (_instance) return _instance;
  _instance = new OutboxEmailService();
  return _instance;
}

export function setEmailService(svc: EmailService): void {
  _instance = svc;
}
