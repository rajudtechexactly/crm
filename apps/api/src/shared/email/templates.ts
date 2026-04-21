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

export const templates = {
  "verify-email": verifyEmail,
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
