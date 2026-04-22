import nodemailer, { type Transporter } from "nodemailer";
import { config, isTest } from "../config.js";
import { logger } from "../logger.js";
import { templates, type TemplateName, type TemplatePayload } from "./templates.js";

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
  ): Promise<void>;
}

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
  ): Promise<void> {
    const rendered = templates[template](payload as never);
    await this.transporter.sendMail({
      from: config.smtp.from,
      to,
      subject: rendered.subject,
      html: rendered.html,
      text: rendered.text,
    });
    logger.info({ template, to }, "email sent");
  }
}

class ConsoleTransport implements EmailTransport {
  async send<T extends TemplateName>(
    template: T,
    to: string,
    payload: TemplatePayload<T>,
  ): Promise<void> {
    const rendered = templates[template](payload as never);
    logger.info(
      { template, to, subject: rendered.subject, payload },
      "[DEV EMAIL] skipping SMTP — SMTP creds not set",
    );
    logger.info({ text: rendered.text }, "[DEV EMAIL] body");
  }
}

export class MemoryEmailTransport implements EmailTransport {
  public readonly sent: Array<{ template: string; to: string; payload: unknown }> = [];
  public shouldFail = false;

  async send<T extends TemplateName>(
    template: T,
    to: string,
    payload: TemplatePayload<T>,
  ): Promise<void> {
    if (this.shouldFail) throw new Error("transport-failed");
    this.sent.push({ template, to, payload });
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
