// Story 9.3 — SMS template registry. Mirrors the email templates module shape:
// each template is a pure render function `(payload) => string` and the registry
// is type-indexed so callers get payload inference.
//
// Two templates ship initially: `invoice-sent` and `payment-reminder`. The
// email side has 5 (verify/reset/invite + the two above) because verify/reset/
// invite are auth-flow emails where SMS doesn't add value (no MFA in P1).
//
// Templates render plain text only — no HTML, no escaping. Each variable maps
// 1:1 to an MSG91 DLT template variable in production (the `template_id` env
// var indirection is in SmsTransport; the actual variable mapping is here).

type TemplateDef<P> = (payload: P) => string;

type InvoiceSentPayload = {
  tenantName: string;
  invoiceNumber: string;
  totalFormatted: string;
  paymentUrl: string;
};

const invoiceSent: TemplateDef<InvoiceSentPayload> = ({
  tenantName,
  invoiceNumber,
  totalFormatted,
  paymentUrl,
}) =>
  `${tenantName}: Invoice ${invoiceNumber} for ${totalFormatted}. Pay: ${paymentUrl}`;

type PaymentReminderPayload = {
  tenantName: string;
  invoiceNumber: string;
  formattedAmount: string;
  paymentUrl: string;
};

const paymentReminder: TemplateDef<PaymentReminderPayload> = ({
  tenantName,
  invoiceNumber,
  formattedAmount,
  paymentUrl,
}) =>
  `Reminder from ${tenantName}: Invoice ${invoiceNumber} for ${formattedAmount} is due. Pay: ${paymentUrl}`;

// Story 13.1+13.2 — sent by the notification consumer when a payment lands
// against an invoice (in-tenant alert to OWNER+ADMIN with `smsEnabled` on).
type InvoicePaidPayload = {
  tenantName: string;
  invoiceNumber: string;
  totalFormatted: string;
  customerName: string;
};

const invoicePaid: TemplateDef<InvoicePaidPayload> = ({
  tenantName,
  invoiceNumber,
  totalFormatted,
  customerName,
}) =>
  `${tenantName}: Invoice ${invoiceNumber} (${totalFormatted}) paid by ${customerName}.`;

export const templates = {
  "invoice-sent": invoiceSent,
  "payment-reminder": paymentReminder,
  "invoice-paid": invoicePaid,
};

export type TemplateName = keyof typeof templates;
export type TemplatePayload<T extends TemplateName> = Parameters<
  (typeof templates)[T]
>[0];
