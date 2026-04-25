import { config, isTest } from "../config.js";
import { logger } from "../logger.js";
import { AppError } from "../errors.js";
import {
  templates,
  type TemplateName,
  type TemplatePayload,
} from "./templates.js";

/**
 * Low-level SMS delivery. The SmsService writes outbox rows; the SmsWorker
 * reads them and calls a Transport to actually deliver.
 *
 * Four implementations:
 *   - TwilioTransport          — production / staging delivery (only provider).
 *   - IndianAwareSmsTransport  — wraps Twilio; enforces E.164 input and logs
 *                                a `warn` when the recipient isn't +91, so
 *                                ops sees the more-expensive international
 *                                sends (Story 9.3 AC2).
 *   - ConsoleSmsTransport      — dev fallback when Twilio creds are missing.
 *   - MemorySmsTransport       — used in tests; captures every send().
 *
 * "Delivered status" semantics: a 2xx response from Twilio is "provider
 * accepted"; true handset delivery is asynchronous via DLR webhooks (deferred
 * to P3). For Story 9.3 AC1, transport-acknowledged delivery is sufficient.
 */
export interface SmsTransport {
  send<T extends TemplateName>(
    template: T,
    to: string,
    payload: TemplatePayload<T>,
  ): Promise<{ providerId: string }>;
}

const E164_RE = /^\+\d{6,15}$/;

function assertE164(to: string): void {
  if (!E164_RE.test(to)) {
    throw new AppError(
      "INVALID_PHONE",
      400,
      `Phone number must be E.164 (e.g. +911234567890). Got: ${to}`,
    );
  }
}

/**
 * Twilio REST API transport. Uses the Messages resource
 * (https://api.twilio.com/2010-04-01/Accounts/{Sid}/Messages.json) with HTTP
 * Basic auth. Twilio accepts arbitrary text — no template registration needed.
 */
export class TwilioTransport implements SmsTransport {
  async send<T extends TemplateName>(
    template: T,
    to: string,
    payload: TemplatePayload<T>,
  ): Promise<{ providerId: string }> {
    const { accountSid, authToken, fromNumber } = config.sms.twilio;
    if (!accountSid || !authToken || !fromNumber) {
      throw new AppError(
        "TWILIO_NOT_CONFIGURED",
        503,
        "Twilio is not configured. Set TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, and TWILIO_FROM_NUMBER.",
      );
    }
    const rendered = templates[template](payload as never);
    const auth = Buffer.from(`${accountSid}:${authToken}`).toString("base64");
    const body = new URLSearchParams({
      To: to,
      From: fromNumber,
      Body: rendered,
    });
    const res = await fetch(
      `https://api.twilio.com/2010-04-01/Accounts/${accountSid}/Messages.json`,
      {
        method: "POST",
        headers: {
          Authorization: `Basic ${auth}`,
          "Content-Type": "application/x-www-form-urlencoded",
        },
        body: body.toString(),
      },
    );
    if (!res.ok) {
      const text = await res.text().catch(() => "");
      throw new Error(`Twilio send failed: HTTP ${res.status} ${text}`);
    }
    const json = (await res.json().catch(() => ({}))) as { sid?: string };
    return { providerId: json.sid ?? "twilio-ok" };
  }
}

/**
 * Wraps an inner transport to enforce E.164 input and log a `warn` when the
 * recipient isn't +91 (Story 9.3 AC2). Twilio international SMS rates are
 * substantially higher than US/India domestic; the warn gives ops a single
 * place to grep for unexpected international traffic.
 *
 * Throws `INVALID_PHONE` for anything that isn't E.164 — the inner provider
 * doesn't accept non-E.164 cleanly and we'd rather fail fast.
 */
export class IndianAwareSmsTransport implements SmsTransport {
  constructor(private readonly inner: SmsTransport) {}

  async send<T extends TemplateName>(
    template: T,
    to: string,
    payload: TemplatePayload<T>,
  ): Promise<{ providerId: string }> {
    assertE164(to);
    if (!to.startsWith("+91")) {
      logger.warn(
        { to, template },
        "sms: non-Indian number — international Twilio send",
      );
    }
    return this.inner.send(template, to, payload);
  }
}

/** Dev fallback when Twilio creds are absent. */
export class ConsoleSmsTransport implements SmsTransport {
  async send<T extends TemplateName>(
    template: T,
    to: string,
    payload: TemplatePayload<T>,
  ): Promise<{ providerId: string }> {
    assertE164(to);
    const rendered = templates[template](payload as never);
    logger.info(
      { template, to, text: rendered },
      "[DEV SMS] skipping Twilio — creds not set",
    );
    return { providerId: "console-dev" };
  }
}

/** In-memory transport for tests — captures every send for assertions. */
export class MemorySmsTransport implements SmsTransport {
  public readonly sent: Array<{
    template: string;
    to: string;
    payload: unknown;
    providerId: string;
  }> = [];
  public shouldFail = false;

  async send<T extends TemplateName>(
    template: T,
    to: string,
    payload: TemplatePayload<T>,
  ): Promise<{ providerId: string }> {
    if (this.shouldFail) throw new Error("transport-failed");
    const providerId = `mem-${this.sent.length + 1}`;
    this.sent.push({ template, to, payload, providerId });
    return { providerId };
  }
}

let _transport: SmsTransport | null = null;

export function smsTransport(): SmsTransport {
  if (_transport) return _transport;
  if (isTest) {
    _transport = new MemorySmsTransport();
  } else {
    const { accountSid, authToken, fromNumber } = config.sms.twilio;
    if (!accountSid || !authToken || !fromNumber) {
      _transport = new ConsoleSmsTransport();
    } else {
      _transport = new IndianAwareSmsTransport(new TwilioTransport());
    }
  }
  return _transport;
}

export function setSmsTransport(t: SmsTransport): void {
  _transport = t;
}
