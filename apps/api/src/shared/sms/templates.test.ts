import { describe, it, expect } from "vitest";
import { templates } from "./templates.js";

// Story 9.3 — SMS template snapshots. Plain-text, no HTML, no escaping. The
// `<` `&` `"` chars in tenantName here are defensive: if anyone ever wraps
// these renderers with HTML escaping (wrong for SMS), the snapshots diff
// loudly. Mirror of the email templates snapshot test.

describe("sms templates — render snapshots", () => {
  it("invoice-sent", () => {
    const r = templates["invoice-sent"]({
      tenantName: 'Acme & "Sons"',
      invoiceNumber: "INV-2026-0001",
      totalFormatted: "₹1,180.00",
      paymentUrl: "https://stripe.test/cs_xxx",
    });
    expect(r).toMatchInlineSnapshot(`"Acme & "Sons": Invoice INV-2026-0001 for ₹1,180.00. Pay: https://stripe.test/cs_xxx"`);
  });

  it("payment-reminder", () => {
    const r = templates["payment-reminder"]({
      tenantName: 'Acme & "Sons"',
      invoiceNumber: "INV-2026-0001",
      formattedAmount: "₹1,180.00",
      paymentUrl: "https://stripe.test/cs_xxx",
    });
    expect(r).toMatchInlineSnapshot(`"Reminder from Acme & "Sons": Invoice INV-2026-0001 for ₹1,180.00 is due. Pay: https://stripe.test/cs_xxx"`);
  });
});
