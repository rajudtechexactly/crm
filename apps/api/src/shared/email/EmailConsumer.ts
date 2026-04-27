import { logger } from "../logger.js";
import { EventConsumer } from "../events/EventConsumer.js";
import type { EmailSendPayload } from "../events/types.js";
import { ROUTING_KEYS } from "../events/types.js";
import { emailTransport, type EmailAttachment } from "./EmailTransport.js";
import type { TemplateName, TemplatePayload } from "./templates.js";
import {
  loadInvoiceForRender,
  loadTenantBrandingForRender,
} from "../../modules/invoices/service.js";
import { renderInvoicePdf } from "../../modules/invoices/pdf/renderer.js";

/**
 * Story 11.4 — replaces the in-process EmailWorker with a RabbitMQ consumer.
 *
 * Subscribes to `email.send`. Producer (every `emailService().enqueue(...)`
 * call site) writes one event_outbox row inside its tx; the
 * EventOutboxPoller publishes it; this consumer drains and dispatches to
 * `emailTransport().send()`.
 *
 * Failure modes inherit from the EventConsumer base class: throw → republish
 * to crm.events.retry (30s broker-managed wait); 3 throws → DLQ with full
 * payload + last error visible at /admin/dlq.
 *
 * On-demand render: when `payload.renderInvoicePdfId` is set the consumer
 * loads invoice + tenant + renders PDF + attaches before sending. This is
 * how invoice send avoids paying the 200–500ms render cost on the request
 * path while keeping the customer-facing PDF identical to today's bytes.
 */

function decodeAttachments(
  attachments: EmailSendPayload["attachments"],
): EmailAttachment[] | undefined {
  if (!attachments || attachments.length === 0) return undefined;
  return attachments.map((a) => ({
    filename: a.filename,
    contentType: a.contentType,
    content: Buffer.from(a.contentBase64, "base64"),
  }));
}

function maskEmail(addr: string): string {
  const at = addr.indexOf("@");
  if (at <= 0) return addr;
  const local = addr.slice(0, at);
  const domain = addr.slice(at);
  if (local.length <= 1) return `*${domain}`;
  return `${local[0]}***${domain}`;
}

/**
 * Exported for direct invocation in `email-consumer.test.ts`. The
 * EventConsumer base class wires this same handler into the message
 * dispatch path; the test bypasses the broker but keeps the handler
 * identical to production.
 */
export async function handleEmailSend(ev: {
  routingKey: string;
  payload: EmailSendPayload;
}): Promise<void> {
  if (ev.routingKey !== ROUTING_KEYS.EMAIL_SEND) {
    logger.info(
      { routingKey: ev.routingKey },
      "email-sender: no handler for routing key (no-op)",
    );
    return;
  }
  const { template, to, payload, attachments, renderInvoicePdfId } = ev.payload;

  let resolvedAttachments: EmailAttachment[] | undefined =
    decodeAttachments(attachments);

  if (renderInvoicePdfId) {
    const invoice = await loadInvoiceForRender(renderInvoicePdfId);
    const tenant = await loadTenantBrandingForRender(invoice.tenantId);
    const pdf = await renderInvoicePdf(invoice, tenant);
    const renderedAttachment: EmailAttachment = {
      filename: `${invoice.number}.pdf`,
      contentType: "application/pdf",
      content: pdf,
    };
    resolvedAttachments = resolvedAttachments
      ? [...resolvedAttachments, renderedAttachment]
      : [renderedAttachment];
  }

  await emailTransport().send(
    template as TemplateName,
    to,
    payload as TemplatePayload<TemplateName>,
    resolvedAttachments ? { attachments: resolvedAttachments } : undefined,
  );

  logger.info(
    {
      template,
      to: maskEmail(to),
      attachments: resolvedAttachments?.length ?? 0,
    },
    "email-sender: sent",
  );
}

export const emailEventConsumer = new EventConsumer<EmailSendPayload>({
  name: "email-sender",
  bindings: [ROUTING_KEYS.EMAIL_SEND],
  handler: handleEmailSend,
});
