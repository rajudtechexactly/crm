import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import request from "supertest";
import { createApp } from "../../app.js";
import { rawPrisma } from "../../shared/db-escape.js";
import { signAccess } from "../../shared/jwt.js";
import { createWithOwner } from "../tenants/repo.js";
import { config } from "../../shared/config.js";
import { _resetStripeForTest } from "./stripe/client.js";

// Hoisted mock so the SDK constructor returns our spy. Stripe's `checkout.
// sessions.create` is the only method exercised by createForInvoice.
const sessionsCreate = vi.fn();
vi.mock("stripe", () => {
  return {
    default: vi.fn().mockImplementation(() => ({
      checkout: { sessions: { create: sessionsCreate } },
    })),
  };
});

const app = createApp();

async function seedAuthed() {
  const t = await rawPrisma().$transaction((tx) =>
    createWithOwner(tx, {
      orgName: "Acme",
      email: "owner@acme.test",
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
  // Provide a non-empty secret so the lazy stripe() client doesn't throw
  // STRIPE_NOT_CONFIGURED. The mocked SDK ignores the value entirely.
  (config.stripe as { secretKey: string }).secretKey = "sk_test_ignored";
  // Reset the cached client so each test sees the fresh secret.
  _resetStripeForTest();
  sessionsCreate.mockReset();
});
afterEach(() => {
  (config.stripe as { secretKey: string }).secretKey = originalSecret;
  _resetStripeForTest();
});

describe("POST /invoices/:id/payment-link", () => {
  it("AC3: SENT invoice with positive balance → 200 + checkout url; metadata carries invoiceId+tenantId", async () => {
    const { token, tenantId } = await seedAuthed();
    const id = await createSentInvoice(token);
    sessionsCreate.mockResolvedValue({ url: "https://stripe.test/cs_xxx" });

    const res = await request(app)
      .post(`/invoices/${id}/payment-link`)
      .set("Authorization", `Bearer ${token}`);
    expect(res.status).toBe(200);
    expect(res.body.data.url).toBe("https://stripe.test/cs_xxx");

    expect(sessionsCreate).toHaveBeenCalledTimes(1);
    const args = sessionsCreate.mock.calls[0]![0];
    expect(args.mode).toBe("payment");
    expect(args.line_items[0].price_data.currency).toBe("inr");
    expect(args.line_items[0].price_data.unit_amount).toBe(118000); // 100k + 18% tax
    expect(args.metadata).toEqual({ invoiceId: id, tenantId });
  });

  it("DRAFT invoice → 409 INVOICE_NOT_PAYABLE", async () => {
    const { token } = await seedAuthed();
    const draftRes = await request(app)
      .post("/invoices")
      .set("Authorization", `Bearer ${token}`)
      .send(minimalBody);
    const id = draftRes.body.data.id;

    const res = await request(app)
      .post(`/invoices/${id}/payment-link`)
      .set("Authorization", `Bearer ${token}`);
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe("INVOICE_NOT_PAYABLE");
    expect(sessionsCreate).not.toHaveBeenCalled();
  });

  it("fully paid invoice (balance == 0) → 409 INVOICE_FULLY_PAID", async () => {
    const { token } = await seedAuthed();
    const id = await createSentInvoice(token);
    // Mark fully paid via the manual endpoint so paidCents is consistent.
    const inv = await rawPrisma().invoice.findUnique({
      where: { id },
      select: { totalCents: true },
    });
    await request(app)
      .post(`/invoices/${id}/payments`)
      .set("Authorization", `Bearer ${token}`)
      .send({
        amountCents: Number(inv!.totalCents),
        method: "BANK_TRANSFER",
        paidAt: "2026-04-23T10:00:00.000Z",
      });

    const res = await request(app)
      .post(`/invoices/${id}/payment-link`)
      .set("Authorization", `Bearer ${token}`);
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe("INVOICE_FULLY_PAID");
    expect(sessionsCreate).not.toHaveBeenCalled();
  });

  it("STRIPE_SECRET_KEY unset → 503 STRIPE_NOT_CONFIGURED", async () => {
    (config.stripe as { secretKey: string }).secretKey = "";
    const { token } = await seedAuthed();
    const id = await createSentInvoice(token);

    const res = await request(app)
      .post(`/invoices/${id}/payment-link`)
      .set("Authorization", `Bearer ${token}`);
    expect(res.status).toBe(503);
    expect(res.body.error.code).toBe("STRIPE_NOT_CONFIGURED");
  });
});
