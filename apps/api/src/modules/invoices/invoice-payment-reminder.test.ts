import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import request from "supertest";
import { createApp } from "../../app.js";
import { rawPrisma } from "../../shared/db-escape.js";
import { signAccess } from "../../shared/jwt.js";
import { createWithOwner } from "../tenants/repo.js";
import { config } from "../../shared/config.js";
import { _resetStripeForTest } from "../payments/stripe/client.js";
import { memoryTransport } from "../../test/setup.js";

// Mock the Stripe SDK — the reminder service indirectly calls
// stripe().checkout.sessions.create through createCheckoutForInvoice.
const sessionsCreate = vi.fn();
vi.mock("stripe", () => {
  return {
    default: vi.fn().mockImplementation(() => ({
      checkout: { sessions: { create: sessionsCreate } },
    })),
  };
});

const app = createApp();

async function seedAuthed(orgName = "Acme") {
  const t = await rawPrisma().$transaction((tx) =>
    createWithOwner(tx, {
      orgName,
      email: `${orgName.toLowerCase()}@example.com`,
      password: "Aa1bcdefghij",
    }),
  );
  await rawPrisma().user.update({
    where: { id: t.userId },
    data: { isVerified: true },
  });
  await rawPrisma().tenant.update({
    where: { id: t.tenantId },
    data: { gstin: "27ABCDE1234F1Z5" },
  });
  return {
    tenantId: t.tenantId,
    userId: t.userId,
    token: signAccess({ sub: t.userId, tenantId: t.tenantId, role: "OWNER" }),
  };
}

const minimalBody = {
  customerSnapshot: { name: "Acme Customer", email: "billing@acme.test" },
  issueDate: "2026-04-22",
  currency: "INR",
  lines: [
    { description: "Annual plan", quantity: "1", unitPriceCents: 100_000, taxRatePercent: 18 },
  ],
};

async function createSentInvoice(token: string): Promise<string> {
  const res = await request(app)
    .post("/invoices")
    .set("Authorization", `Bearer ${token}`)
    .send(minimalBody);
  const id = res.body.data.id;
  await rawPrisma().invoice.update({ where: { id }, data: { status: "SENT" } });
  return id;
}

const originalSecret = config.stripe.secretKey;
beforeEach(() => {
  (config.stripe as { secretKey: string }).secretKey = "sk_test_ignored";
  _resetStripeForTest();
  sessionsCreate.mockReset();
  sessionsCreate.mockResolvedValue({ url: "https://stripe.test/cs_xxx" });
});
afterEach(() => {
  (config.stripe as { secretKey: string }).secretKey = originalSecret;
  _resetStripeForTest();
});

describe("POST /invoices/:id/payment-reminder", () => {
  it("AC: SENT + balance>0 + customer.email + Stripe → 202; outbox row written with paymentUrl + formattedAmount", async () => {
    const { token } = await seedAuthed();
    const id = await createSentInvoice(token);

    const res = await request(app)
      .post(`/invoices/${id}/payment-reminder`)
      .set("Authorization", `Bearer ${token}`);
    expect(res.status).toBe(202);
    expect(res.body.data).toEqual({ queued: true });

    // Story 11.4 — SyncEmailService dispatches synchronously to memoryTransport.
    const reminders = memoryTransport.sent.filter(
      (s) => s.template === "payment-reminder",
    );
    expect(reminders).toHaveLength(1);
    expect(reminders[0]!.to).toBe("billing@acme.test");
    const payload = reminders[0]!.payload as Record<string, unknown>;
    expect(payload.paymentUrl).toBe("https://stripe.test/cs_xxx");
    expect(payload.invoiceNumber).toMatch(/^INV-/);
    expect(payload.formattedAmount).toBeTypeOf("string");
    // 100k paise + 18% tax = 118,000 paise = ₹1,180.00
    expect(String(payload.formattedAmount)).toContain("1,180");
    expect(payload.customerName).toBe("Acme Customer");
    expect(payload.tenantName).toBe("Acme");
  });

  it("DRAFT invoice → 409 INVOICE_NOT_PAYABLE; no outbox row added", async () => {
    const { token } = await seedAuthed();
    const draft = await request(app)
      .post("/invoices")
      .set("Authorization", `Bearer ${token}`)
      .send(minimalBody);
    const id = draft.body.data.id as string;

    const res = await request(app)
      .post(`/invoices/${id}/payment-reminder`)
      .set("Authorization", `Bearer ${token}`);
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe("INVOICE_NOT_PAYABLE");

    const reminders = memoryTransport.sent.filter(
      (s) => s.template === "payment-reminder",
    );
    expect(reminders).toHaveLength(0);
  });

  it("CANCELLED invoice → 409 INVOICE_NOT_PAYABLE", async () => {
    const { token } = await seedAuthed();
    const id = await createSentInvoice(token);
    await rawPrisma().invoice.update({ where: { id }, data: { status: "CANCELLED" } });

    const res = await request(app)
      .post(`/invoices/${id}/payment-reminder`)
      .set("Authorization", `Bearer ${token}`);
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe("INVOICE_NOT_PAYABLE");
  });

  it("PAID (balance=0) → 409 INVOICE_FULLY_PAID", async () => {
    const { token } = await seedAuthed();
    const id = await createSentInvoice(token);
    const inv = await rawPrisma().invoice.findUnique({
      where: { id },
      select: { totalCents: true },
    });
    // Pay it fully via the manual endpoint so paidCents is consistent.
    await request(app)
      .post(`/invoices/${id}/payments`)
      .set("Authorization", `Bearer ${token}`)
      .send({
        amountCents: Number(inv!.totalCents),
        method: "BANK_TRANSFER",
        paidAt: "2026-04-23T10:00:00.000Z",
      });

    const res = await request(app)
      .post(`/invoices/${id}/payment-reminder`)
      .set("Authorization", `Bearer ${token}`);
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe("INVOICE_FULLY_PAID");
  });

  it("missing customer email → 422 NO_CUSTOMER_EMAIL", async () => {
    const { token } = await seedAuthed();
    const noEmailBody = {
      ...minimalBody,
      customerSnapshot: { name: "No Email Customer" },
    };
    const draft = await request(app)
      .post("/invoices")
      .set("Authorization", `Bearer ${token}`)
      .send(noEmailBody);
    const id = draft.body.data.id as string;
    await rawPrisma().invoice.update({ where: { id }, data: { status: "SENT" } });

    const res = await request(app)
      .post(`/invoices/${id}/payment-reminder`)
      .set("Authorization", `Bearer ${token}`);
    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe("NO_CUSTOMER_EMAIL");
  });

  it("cross-tenant invoice id → 404", async () => {
    const a = await seedAuthed("Alpha");
    const b = await seedAuthed("Bravo");
    const bId = await createSentInvoice(b.token);

    const res = await request(app)
      .post(`/invoices/${bId}/payment-reminder`)
      .set("Authorization", `Bearer ${a.token}`);
    expect(res.status).toBe(404);
  });
});
