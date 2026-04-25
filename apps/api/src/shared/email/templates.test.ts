import { describe, it, expect } from "vitest";
import { templates } from "./templates.js";

// Story 9.1+9.2 AC4 — one snapshot per transactional template (subject + text +
// html). Golden payloads embed HTML-special chars (`<`, `&`, `"`) in user-
// provided fields so the snapshots also pin the `escape()` behavior — accidentally
// removing the helper would diff loudly here.

describe("email templates — render snapshots", () => {
  it("verify-email", () => {
    const r = templates["verify-email"]({
      orgName: 'Smith & "Co" <Global>',
      verifyUrl: "https://app.crm.test/verify?token=abc123",
    });
    expect(r.subject).toMatchInlineSnapshot(`"Verify your email for Smith & "Co" <Global>"`);
    expect(r.text).toMatchInlineSnapshot(`
      "Welcome to CRM SaaS! Confirm your email: https://app.crm.test/verify?token=abc123
      This link expires in 24 hours."
    `);
    expect(r.html).toMatchInlineSnapshot(`
      "
          <div style="font-family:Inter,Arial,sans-serif;max-width:560px;margin:auto;padding:24px">
            <h2>Welcome to Smith &amp; &quot;Co&quot; &lt;Global&gt;</h2>
            <p>Confirm your email to activate your account.</p>
            <p style="margin:24px 0">
              <a href="https://app.crm.test/verify?token=abc123" style="background:#4f46e5;color:#fff;padding:12px 20px;border-radius:6px;text-decoration:none">Verify email</a>
            </p>
            <p style="color:#6b7280;font-size:13px">This link expires in 24 hours.</p>
          </div>"
    `);
  });

  it("reset-password", () => {
    const r = templates["reset-password"]({
      resetUrl: "https://app.crm.test/reset?token=xyz789",
      ttlHours: 1,
    });
    expect(r.subject).toMatchInlineSnapshot(`"Reset your CRM SaaS password"`);
    expect(r.text).toMatchInlineSnapshot(`
      "You requested a password reset.
      Reset it here: https://app.crm.test/reset?token=xyz789
      This link expires in 1 hour(s). If you didn't request this, ignore this email."
    `);
    expect(r.html).toMatchInlineSnapshot(`
      "
          <div style="font-family:Inter,Arial,sans-serif;max-width:560px;margin:auto;padding:24px">
            <h2>Reset your password</h2>
            <p>We received a request to reset the password on your CRM SaaS account.</p>
            <p style="margin:24px 0">
              <a href="https://app.crm.test/reset?token=xyz789" style="background:#4f46e5;color:#fff;padding:12px 20px;border-radius:6px;text-decoration:none">Set a new password</a>
            </p>
            <p style="color:#6b7280;font-size:13px">This link expires in 1 hour(s).</p>
            <p style="color:#6b7280;font-size:13px">If you didn't request this, you can safely ignore this email — your password won't change.</p>
          </div>"
    `);
  });

  it("invite", () => {
    const r = templates["invite"]({
      tenantName: 'Acme & "Sons" <Pvt>',
      invitedBy: "Mary <admin>",
      role: "ADMIN",
      acceptUrl: "https://app.crm.test/invite/accept?token=inv123",
      ttlDays: 7,
    });
    expect(r.subject).toMatchInlineSnapshot(`"You're invited to join Acme & "Sons" <Pvt> on CRM SaaS"`);
    expect(r.text).toMatchInlineSnapshot(`
      "Mary <admin> invited you to join Acme & "Sons" <Pvt> as ADMIN.
      Accept: https://app.crm.test/invite/accept?token=inv123
      This link expires in 7 days."
    `);
    expect(r.html).toMatchInlineSnapshot(`
      "
          <div style="font-family:Inter,Arial,sans-serif;max-width:560px;margin:auto;padding:24px">
            <h2>You're invited to Acme &amp; &quot;Sons&quot; &lt;Pvt&gt;</h2>
            <p><strong>Mary &lt;admin&gt;</strong> invited you to join <strong>Acme &amp; &quot;Sons&quot; &lt;Pvt&gt;</strong> on CRM SaaS as
              <span style="background:#eef2ff;color:#4338ca;padding:2px 8px;border-radius:999px;font-size:12px;font-weight:600">ADMIN</span>.</p>
            <p style="margin:24px 0">
              <a href="https://app.crm.test/invite/accept?token=inv123" style="background:#4f46e5;color:#fff;padding:12px 20px;border-radius:6px;text-decoration:none">Accept invitation</a>
            </p>
            <p style="color:#6b7280;font-size:13px">This link expires in 7 days.</p>
            <p style="color:#6b7280;font-size:13px">If you weren't expecting this email, you can safely ignore it.</p>
          </div>"
    `);
  });

  it("invoice-sent", () => {
    const r = templates["invoice-sent"]({
      invoiceNumber: "INV-2026-0001",
      customerName: 'John "Doe" & Co',
      totalFormatted: "₹1,180.00",
      tenantName: 'Acme & "Sons"',
    });
    expect(r.subject).toMatchInlineSnapshot(`"Invoice INV-2026-0001 from Acme & "Sons""`);
    expect(r.text).toMatchInlineSnapshot(`
      "Hello John "Doe" & Co,

      Acme & "Sons" has sent you invoice INV-2026-0001 for ₹1,180.00. The PDF is attached.

      Thank you for your business."
    `);
    expect(r.html).toMatchInlineSnapshot(`
      "
          <div style="font-family:Inter,Arial,sans-serif;max-width:560px;margin:auto;padding:24px">
            <h2 style="margin:0 0 8px">Invoice INV-2026-0001</h2>
            <p style="color:#475569;margin:0 0 24px">From <strong>Acme &amp; &quot;Sons&quot;</strong></p>
            <p>Hello John &quot;Doe&quot; &amp; Co,</p>
            <p>Please find your invoice attached as a PDF.</p>
            <p style="margin:24px 0">
              <span style="display:inline-block;background:#eef2ff;color:#4338ca;padding:8px 16px;border-radius:6px;font-weight:600">Total: ₹1,180.00</span>
            </p>
            <p style="color:#6b7280;font-size:13px">Thank you for your business.</p>
          </div>"
    `);
  });

  it("invoice-paid", () => {
    const r = templates["invoice-paid"]({
      recipientName: 'Owner & "Co"',
      invoiceNumber: "INV-2026-0001",
      totalFormatted: "₹1,180.00",
      customerName: 'John "Doe" & Co',
      tenantName: 'Acme & "Sons"',
      invoiceUrl: "https://app.crm.test/invoices/abc-123",
    });
    expect(r.subject).toMatchInlineSnapshot(`"Invoice INV-2026-0001 paid — ₹1,180.00"`);
    expect(r.text).toMatchInlineSnapshot(`
      "Hi Owner & "Co",

      John "Doe" & Co just paid invoice INV-2026-0001 (₹1,180.00) in full.

      View the invoice: https://app.crm.test/invoices/abc-123

      — Acme & "Sons""
    `);
    expect(r.html).toMatchInlineSnapshot(`
      "
          <div style="font-family:Inter,Arial,sans-serif;max-width:560px;margin:auto;padding:24px">
            <h2 style="margin:0 0 8px">Invoice INV-2026-0001 paid</h2>
            <p style="color:#475569;margin:0 0 24px">From <strong>Acme &amp; &quot;Sons&quot;</strong></p>
            <p>Hi Owner &amp; &quot;Co&quot;,</p>
            <p><strong>John &quot;Doe&quot; &amp; Co</strong> just paid invoice <strong>INV-2026-0001</strong> for <strong>₹1,180.00</strong> in full.</p>
            <p style="margin:24px 0">
              <a href="https://app.crm.test/invoices/abc-123" style="background:#059669;color:#fff;padding:12px 20px;border-radius:6px;text-decoration:none;font-weight:600">View invoice</a>
            </p>
            <p style="color:#6b7280;font-size:13px">You can manage which notifications you receive in Settings → Notifications.</p>
          </div>"
    `);
  });

  it("payment-reminder", () => {
    const r = templates["payment-reminder"]({
      customerName: 'John "Doe" & Co',
      invoiceNumber: "INV-2026-0001",
      formattedAmount: "₹1,180.00",
      dueDate: "2026-04-30",
      paymentUrl: "https://stripe.test/cs_xxx",
      tenantName: 'Acme & "Sons"',
    });
    expect(r.subject).toMatchInlineSnapshot(`"Reminder: Invoice INV-2026-0001 — ₹1,180.00 due"`);
    expect(r.text).toMatchInlineSnapshot(`
      "Hello John "Doe" & Co,

      This is a friendly reminder that invoice INV-2026-0001 for ₹1,180.00 is outstanding. Originally due 2026-04-30.

      Pay online: https://stripe.test/cs_xxx

      — Acme & "Sons""
    `);
    expect(r.html).toMatchInlineSnapshot(`
      "
          <div style="font-family:Inter,Arial,sans-serif;max-width:560px;margin:auto;padding:24px">
            <h2 style="margin:0 0 8px">Reminder: Invoice INV-2026-0001</h2>
            <p style="color:#475569;margin:0 0 24px">From <strong>Acme &amp; &quot;Sons&quot;</strong></p>
            <p>Hello John &quot;Doe&quot; &amp; Co,</p>
            <p>This is a friendly reminder that invoice <strong>INV-2026-0001</strong> for <strong>₹1,180.00</strong> is outstanding. Originally due 2026-04-30.</p>
            <p style="margin:24px 0">
              <a href="https://stripe.test/cs_xxx" style="background:#059669;color:#fff;padding:12px 20px;border-radius:6px;text-decoration:none;font-weight:600">Pay now</a>
            </p>
            <p style="color:#6b7280;font-size:13px">If the button doesn't work, copy this link into your browser:<br/><span style="font-family:monospace;color:#475569;word-break:break-all">https://stripe.test/cs_xxx</span></p>
            <p style="color:#6b7280;font-size:13px">If you've already paid in the last day or two, please disregard this reminder — payment can take a moment to reflect on our side.</p>
          </div>"
    `);
  });

  it("payment-reminder — null dueDate falls back to 'Outstanding balance.'", () => {
    const r = templates["payment-reminder"]({
      customerName: "Jane",
      invoiceNumber: "INV-2026-0002",
      formattedAmount: "₹500.00",
      dueDate: null,
      paymentUrl: "https://stripe.test/cs_yyy",
      tenantName: "Acme",
    });
    expect(r.text).toContain("Outstanding balance.");
    expect(r.html).toContain("Outstanding balance.");
  });
});
