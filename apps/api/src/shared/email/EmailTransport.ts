import nodemailer, { type Transporter } from "nodemailer";
import { config, isTest } from "../config.js";
import { logger } from "../logger.js";
import { templates, type TemplateName, type TemplatePayload } from "./templates.js";

export type EmailAttachment = {
  filename: string;
  content: Buffer;
  contentType: string;
};

export type SendOpts = {
  attachments?: EmailAttachment[];
};

/**
 * Low-level email delivery. The EmailService writes outbox rows; the
 * EmailWorker reads them and calls a Transport to actually deliver.
 *
 * Three implementations:
 *   - NodemailerTransport — production / staging SMTP delivery.
 *   - ConsoleTransport    — dev fallback when SMTP creds are missing.
 *   - MemoryTransport     — used in tests; captures every send().
 */
export interface EmailTransport {
  send<T extends TemplateName>(
    template: T,
    to: string,
    payload: TemplatePayload<T>,
    opts?: SendOpts,
  ): Promise<void>;
}

/**
 * Production / staging delivery via SMTP (Story 9.1+9.2). Production = SendGrid
 * SMTP relay; dev = Mailtrap. Swapping = four env vars, no code change:
 *
 *   SendGrid:     SMTP_HOST=smtp.sendgrid.net          SMTP_PORT=587
 *                 SMTP_USER=apikey                     SMTP_PASS=<sendgrid-api-key>
 *
 *   Mailtrap dev: SMTP_HOST=sandbox.smtp.mailtrap.io   SMTP_PORT=2525
 *                 SMTP_USER=<mailtrap-user>            SMTP_PASS=<mailtrap-pass>
 *
 * If we ever need bounce / complaint webhooks (P3+), swap to the SendGrid SDK
 * by implementing `EmailTransport` and calling `setEmailTransport()`.
 */
class NodemailerTransport implements EmailTransport {
  private transporter: Transporter;

  constructor() {
    this.transporter = nodemailer.createTransport({
      host: config.smtp.host,
      port: config.smtp.port,
      auth:
        config.smtp.user && config.smtp.pass
          ? { user: config.smtp.user, pass: config.smtp.pass }
          : undefined,
    });
  }

  async send<T extends TemplateName>(
    template: T,
    to: string,
    payload: TemplatePayload<T>,
    opts: SendOpts = {},
  ): Promise<void> {
    const rendered = templates[template](payload as never);
    await this.transporter.sendMail({
      from: config.smtp.from,
      to,
      subject: rendered.subject,
      html: rendered.html,
      text: rendered.text,
      attachments: opts.attachments?.map((a) => ({
        filename: a.filename,
        content: a.content,
        contentType: a.contentType,
      })),
    });
    logger.info(
      { template, to, attachments: opts.attachments?.length ?? 0 },
      "email sent",
    );
  }
}

class ConsoleTransport implements EmailTransport {
  async send<T extends TemplateName>(
    template: T,
    to: string,
    payload: TemplatePayload<T>,
    opts: SendOpts = {},
  ): Promise<void> {
    const rendered = templates[template](payload as never);
    logger.info(
      {
        template,
        to,
        subject: rendered.subject,
        payload,
        attachments: opts.attachments?.map((a) => ({
          filename: a.filename,
          bytes: a.content.length,
          contentType: a.contentType,
        })),
      },
      "[DEV EMAIL] skipping SMTP — SMTP creds not set",
    );
    logger.info({ text: rendered.text }, "[DEV EMAIL] body");
  }
}

export class MemoryEmailTransport implements EmailTransport {
  public readonly sent: Array<{
    template: string;
    to: string;
    payload: unknown;
    attachments?: EmailAttachment[];
  }> = [];
  public shouldFail = false;

  async send<T extends TemplateName>(
    template: T,
    to: string,
    payload: TemplatePayload<T>,
    opts: SendOpts = {},
  ): Promise<void> {
    if (this.shouldFail) throw new Error("transport-failed");
    this.sent.push({ template, to, payload, attachments: opts.attachments });
  }
}

let _transport: EmailTransport | null = null;

export function emailTransport(): EmailTransport {
  if (_transport) return _transport;
  if (isTest) {
    _transport = new MemoryEmailTransport();
  } else if (!config.smtp.user || !config.smtp.pass) {
    _transport = new ConsoleTransport();
  } else {
    _transport = new NodemailerTransport();
  }
  return _transport;
}

export function setEmailTransport(t: EmailTransport): void {
  _transport = t;
}
