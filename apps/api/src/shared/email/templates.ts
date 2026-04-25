type TemplateDef<P> = (payload: P) => { subject: string; html: string; text: string };

type VerifyEmailPayload = { orgName: string; verifyUrl: string };

const verifyEmail: TemplateDef<VerifyEmailPayload> = ({ orgName, verifyUrl }) => ({
  subject: `Verify your email for ${orgName}`,
  text: `Welcome to CRM SaaS! Confirm your email: ${verifyUrl}\nThis link expires in 24 hours.`,
  html: `
    <div style="font-family:Inter,Arial,sans-serif;max-width:560px;margin:auto;padding:24px">
      <h2>Welcome to ${escape(orgName)}</h2>
      <p>Confirm your email to activate your account.</p>
      <p style="margin:24px 0">
        <a href="${verifyUrl}" style="background:#4f46e5;color:#fff;padding:12px 20px;border-radius:6px;text-decoration:none">Verify email</a>
      </p>
      <p style="color:#6b7280;font-size:13px">This link expires in 24 hours.</p>
    </div>`,
});

type ResetPasswordPayload = { resetUrl: string; ttlHours: number };

const resetPassword: TemplateDef<ResetPasswordPayload> = ({ resetUrl, ttlHours }) => ({
  subject: "Reset your CRM SaaS password",
  text: `You requested a password reset.\nReset it here: ${resetUrl}\nThis link expires in ${ttlHours} hour(s). If you didn't request this, ignore this email.`,
  html: `
    <div style="font-family:Inter,Arial,sans-serif;max-width:560px;margin:auto;padding:24px">
      <h2>Reset your password</h2>
      <p>We received a request to reset the password on your CRM SaaS account.</p>
      <p style="margin:24px 0">
        <a href="${resetUrl}" style="background:#4f46e5;color:#fff;padding:12px 20px;border-radius:6px;text-decoration:none">Set a new password</a>
      </p>
      <p style="color:#6b7280;font-size:13px">This link expires in ${ttlHours} hour(s).</p>
      <p style="color:#6b7280;font-size:13px">If you didn't request this, you can safely ignore this email — your password won't change.</p>
    </div>`,
});

type InvitePayload = {
  tenantName: string;
  invitedBy: string;
  role: string;
  acceptUrl: string;
  ttlDays: number;
};

const invite: TemplateDef<InvitePayload> = ({
  tenantName,
  invitedBy,
  role,
  acceptUrl,
  ttlDays,
}) => ({
  subject: `You're invited to join ${tenantName} on CRM SaaS`,
  text: `${invitedBy} invited you to join ${tenantName} as ${role}.\nAccept: ${acceptUrl}\nThis link expires in ${ttlDays} days.`,
  html: `
    <div style="font-family:Inter,Arial,sans-serif;max-width:560px;margin:auto;padding:24px">
      <h2>You're invited to ${escape(tenantName)}</h2>
      <p><strong>${escape(invitedBy)}</strong> invited you to join <strong>${escape(tenantName)}</strong> on CRM SaaS as
        <span style="background:#eef2ff;color:#4338ca;padding:2px 8px;border-radius:999px;font-size:12px;font-weight:600">${escape(role)}</span>.</p>
      <p style="margin:24px 0">
        <a href="${acceptUrl}" style="background:#4f46e5;color:#fff;padding:12px 20px;border-radius:6px;text-decoration:none">Accept invitation</a>
      </p>
      <p style="color:#6b7280;font-size:13px">This link expires in ${ttlDays} days.</p>
      <p style="color:#6b7280;font-size:13px">If you weren't expecting this email, you can safely ignore it.</p>
    </div>`,
});

type InvoiceSentPayload = {
  invoiceNumber: string;
  customerName: string;
  totalFormatted: string;
  tenantName: string;
};

const invoiceSent: TemplateDef<InvoiceSentPayload> = ({
  invoiceNumber,
  customerName,
  totalFormatted,
  tenantName,
}) => ({
  subject: `Invoice ${invoiceNumber} from ${tenantName}`,
  text: `Hello ${customerName},\n\n${tenantName} has sent you invoice ${invoiceNumber} for ${totalFormatted}. The PDF is attached.\n\nThank you for your business.`,
  html: `
    <div style="font-family:Inter,Arial,sans-serif;max-width:560px;margin:auto;padding:24px">
      <h2 style="margin:0 0 8px">Invoice ${escape(invoiceNumber)}</h2>
      <p style="color:#475569;margin:0 0 24px">From <strong>${escape(tenantName)}</strong></p>
      <p>Hello ${escape(customerName)},</p>
      <p>Please find your invoice attached as a PDF.</p>
      <p style="margin:24px 0">
        <span style="display:inline-block;background:#eef2ff;color:#4338ca;padding:8px 16px;border-radius:6px;font-weight:600">Total: ${escape(totalFormatted)}</span>
      </p>
      <p style="color:#6b7280;font-size:13px">Thank you for your business.</p>
    </div>`,
});

type InvoicePaidPayload = {
  recipientName: string;
  invoiceNumber: string;
  totalFormatted: string;
  customerName: string;
  tenantName: string;
  invoiceUrl: string;
};

const invoicePaid: TemplateDef<InvoicePaidPayload> = ({
  recipientName,
  invoiceNumber,
  totalFormatted,
  customerName,
  tenantName,
  invoiceUrl,
}) => ({
  subject: `Invoice ${invoiceNumber} paid — ${totalFormatted}`,
  text: `Hi ${recipientName},\n\n${customerName} just paid invoice ${invoiceNumber} (${totalFormatted}) in full.\n\nView the invoice: ${invoiceUrl}\n\n— ${tenantName}`,
  html: `
    <div style="font-family:Inter,Arial,sans-serif;max-width:560px;margin:auto;padding:24px">
      <h2 style="margin:0 0 8px">Invoice ${escape(invoiceNumber)} paid</h2>
      <p style="color:#475569;margin:0 0 24px">From <strong>${escape(tenantName)}</strong></p>
      <p>Hi ${escape(recipientName)},</p>
      <p><strong>${escape(customerName)}</strong> just paid invoice <strong>${escape(invoiceNumber)}</strong> for <strong>${escape(totalFormatted)}</strong> in full.</p>
      <p style="margin:24px 0">
        <a href="${invoiceUrl}" style="background:#059669;color:#fff;padding:12px 20px;border-radius:6px;text-decoration:none;font-weight:600">View invoice</a>
      </p>
      <p style="color:#6b7280;font-size:13px">You can manage which notifications you receive in Settings → Notifications.</p>
    </div>`,
});

type PaymentReminderPayload = {
  customerName: string;
  invoiceNumber: string;
  formattedAmount: string;
  dueDate: string | null;
  paymentUrl: string;
  tenantName: string;
};

const paymentReminder: TemplateDef<PaymentReminderPayload> = ({
  customerName,
  invoiceNumber,
  formattedAmount,
  dueDate,
  paymentUrl,
  tenantName,
}) => {
  const dueLine = dueDate
    ? `Originally due ${dueDate}.`
    : "Outstanding balance.";
  return {
    subject: `Reminder: Invoice ${invoiceNumber} — ${formattedAmount} due`,
    text: `Hello ${customerName},\n\nThis is a friendly reminder that invoice ${invoiceNumber} for ${formattedAmount} is outstanding. ${dueLine}\n\nPay online: ${paymentUrl}\n\n— ${tenantName}`,
    html: `
    <div style="font-family:Inter,Arial,sans-serif;max-width:560px;margin:auto;padding:24px">
      <h2 style="margin:0 0 8px">Reminder: Invoice ${escape(invoiceNumber)}</h2>
      <p style="color:#475569;margin:0 0 24px">From <strong>${escape(tenantName)}</strong></p>
      <p>Hello ${escape(customerName)},</p>
      <p>This is a friendly reminder that invoice <strong>${escape(invoiceNumber)}</strong> for <strong>${escape(formattedAmount)}</strong> is outstanding. ${escape(dueLine)}</p>
      <p style="margin:24px 0">
        <a href="${paymentUrl}" style="background:#059669;color:#fff;padding:12px 20px;border-radius:6px;text-decoration:none;font-weight:600">Pay now</a>
      </p>
      <p style="color:#6b7280;font-size:13px">If the button doesn't work, copy this link into your browser:<br/><span style="font-family:monospace;color:#475569;word-break:break-all">${escape(paymentUrl)}</span></p>
      <p style="color:#6b7280;font-size:13px">If you've already paid in the last day or two, please disregard this reminder — payment can take a moment to reflect on our side.</p>
    </div>`,
  };
};

export const templates = {
  "verify-email": verifyEmail,
  "reset-password": resetPassword,
  invite,
  "invoice-sent": invoiceSent,
  "invoice-paid": invoicePaid,
  "payment-reminder": paymentReminder,
};

export type TemplateName = keyof typeof templates;
export type TemplatePayload<T extends TemplateName> = Parameters<
  (typeof templates)[T]
>[0];

function escape(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}
