import { afterEach, beforeEach, describe, expect, it } from "vitest";
import crypto from "node:crypto";
import request from "supertest";
import { createApp } from "../../app.js";
import { rawPrisma } from "../../shared/db-escape.js";
import { signAccess } from "../../shared/jwt.js";
import { createWithOwner } from "../tenants/repo.js";
import { config } from "../../shared/config.js";
import { _resetStripeForTest } from "../payments/stripe/client.js";

const app = createApp();
const TEST_WEBHOOK_SECRET = "whsec_test_audit_10_1";

const originalSecretKey = config.stripe.secretKey;
const originalWebhookSecret = config.stripe.webhookSecret;
beforeEach(() => {
  (config.stripe as { secretKey: string }).secretKey = "sk_test_ignored";
  (config.stripe as { webhookSecret: string }).webhookSecret = TEST_WEBHOOK_SECRET;
  _resetStripeForTest();
});
afterEach(() => {
  (config.stripe as { secretKey: string }).secretKey = originalSecretKey;
  (config.stripe as { webhookSecret: string }).webhookSecret = originalWebhookSecret;
  _resetStripeForTest();
});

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
    data: { isVerified: true, role: "OWNER" },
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

async function createSentInvoice(token: string) {
  const res = await request(app)
    .post("/invoices")
    .set("Authorization", `Bearer ${token}`)
    .send(minimalBody);
  if (res.status !== 201) throw new Error(`createInvoice failed: ${res.status}`);
  const id = res.body.data.id as string;
  await rawPrisma().invoice.update({ where: { id }, data: { status: "SENT" } });
  const inv = await rawPrisma().invoice.findUnique({
    where: { id },
    select: { totalCents: true },
  });
  return { id, totalCents: inv!.totalCents };
}

function buildSignedEvent(opts: {
  invoiceId: string;
  tenantId: string;
  amountTotalCents: number;
  paymentIntentId: string;
}): { rawBody: string; signature: string } {
  const event = {
    id: `evt_test_${crypto.randomBytes(8).toString("hex")}`,
    object: "event",
    type: "checkout.session.completed",
    api_version: "2024-04-10",
    created: Math.floor(Date.now() / 1000),
    livemode: false,
    pending_webhooks: 1,
    request: { id: null, idempotency_key: null },
    data: {
      object: {
        id: `cs_test_${crypto.randomBytes(8).toString("hex")}`,
        object: "checkout.session",
        mode: "payment",
        status: "complete",
        payment_status: "paid",
        amount_total: opts.amountTotalCents,
        currency: "inr",
        payment_intent: opts.paymentIntentId,
        metadata: { invoiceId: opts.invoiceId, tenantId: opts.tenantId },
      },
    },
  };
  const rawBody = JSON.stringify(event);
  const timestamp = Math.floor(Date.now() / 1000);
  const signedPayload = `${timestamp}.${rawBody}`;
  const v1 = crypto
    .createHmac("sha256", TEST_WEBHOOK_SECRET)
    .update(signedPayload, "utf8")
    .digest("hex");
  return { rawBody, signature: `t=${timestamp},v1=${v1}` };
}

describe("audit_log RECORDED rows for payments", () => {
  it("manual payment → audit row with actorUserId + actorRole captured", async () => {
    const { tenantId, userId, token } = await seedAuthed();
    const { id, totalCents } = await createSentInvoice(token);

    const res = await request(app)
      .post(`/invoices/${id}/payments`)
      .set("Authorization", `Bearer ${token}`)
      .send({
        amountCents: Number(totalCents),
        method: "UPI",
        paidAt: "2026-04-23T10:00:00.000Z",
      });
    expect(res.status).toBe(201);

    const audits = await rawPrisma().auditLog.findMany({
      where: { tenantId, action: "RECORDED", entityType: "PAYMENT" },
    });
    expect(audits).toHaveLength(1);
    const row = audits[0]!;
    expect(row.actorUserId).toBe(userId);
    expect(row.actorRole).toBe("OWNER");
    const meta = row.metadata as Record<string, unknown>;
    expect(meta.method).toBe("UPI");
    expect(meta.invoiceId).toBe(id);
    expect(meta.externalProvider).toBeNull();
  });

  it("Stripe webhook payment → audit row with actorUserId=null + provider metadata", async () => {
    const { tenantId, token } = await seedAuthed();
    const { id, totalCents } = await createSentInvoice(token);

    const { rawBody, signature } = buildSignedEvent({
      invoiceId: id,
      tenantId,
      amountTotalCents: Number(totalCents),
      paymentIntentId: "pi_test_audit_10_1",
    });
    const res = await request(app)
      .post("/webhooks/stripe")
      .set("Content-Type", "application/json")
      .set("stripe-signature", signature)
      .send(rawBody);
    expect(res.status).toBe(200);

    const audits = await rawPrisma().auditLog.findMany({
      where: { tenantId, action: "RECORDED", entityType: "PAYMENT" },
    });
    expect(audits).toHaveLength(1);
    const row = audits[0]!;
    expect(row.actorUserId).toBeNull();
    expect(row.actorRole).toBeNull();
    const meta = row.metadata as Record<string, unknown>;
    expect(meta.externalProvider).toBe("stripe");
    expect(meta.externalId).toBe("pi_test_audit_10_1");
  });
});
