import nodemailer, { type Transporter } from "nodemailer";
import { config, isTest } from "../config.js";
import { logger } from "../logger.js";
import { templates, type TemplateName, type TemplatePayload } from "./templates.js";

export interface EmailService {
  send<T extends TemplateName>(
    template: T,
    to: string,
    payload: TemplatePayload<T>,
  ): Promise<void>;
}

class NodemailerEmailService implements EmailService {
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

class ConsoleEmailService implements EmailService {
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

export class MemoryEmailService implements EmailService {
  public readonly sent: Array<{ template: string; to: string; payload: unknown }> = [];
  public shouldFail = false;

  async send<T extends TemplateName>(
    template: T,
    to: string,
    payload: TemplatePayload<T>,
  ): Promise<void> {
    if (this.shouldFail) throw new Error("email-send-failed");
    this.sent.push({ template, to, payload });
  }
}

let _instance: EmailService | null = null;

export function emailService(): EmailService {
  if (_instance) return _instance;
  if (isTest) {
    _instance = new MemoryEmailService();
  } else if (!config.smtp.user || !config.smtp.pass) {
    _instance = new ConsoleEmailService();
  } else {
    _instance = new NodemailerEmailService();
  }
  return _instance;
}

export function setEmailService(svc: EmailService): void {
  _instance = svc;
}
