import { afterEach, beforeEach, describe, expect, it } from "vitest";
import crypto from "node:crypto";
import request from "supertest";
import bcrypt from "bcryptjs";
import { createApp } from "../../app.js";
import { rawPrisma } from "../../shared/db-escape.js";
import { signAccess } from "../../shared/jwt.js";
import { createWithOwner } from "../tenants/repo.js";
import { config } from "../../shared/config.js";
import { _resetStripeForTest } from "../payments/stripe/client.js";
import { flushPaymentReceivedEvents } from "./test-helpers.js";

const app = createApp();
const TEST_WEBHOOK_SECRET = "whsec_test_notifications_9_4";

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

async function seedTenant(): Promise<{
  tenantId: string;
  ownerId: string;
  adminId: string;
  memberId: string;
  ownerToken: string;
}> {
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
  const passwordHash = await bcrypt.hash("Aa1bcdefghij", 4);
  const admin = await rawPrisma().user.create({
    data: {
      tenantId: t.tenantId,
      email: "admin@acme.test",
      passwordHash,
      role: "ADMIN",
      isVerified: true,
    },
  });
  const member = await rawPrisma().user.create({
    data: {
      tenantId: t.tenantId,
      email: "member@acme.test",
      passwordHash,
      role: "MEMBER",
      isVerified: true,
    },
  });
  return {
    tenantId: t.tenantId,
    ownerId: t.userId,
    adminId: admin.id,
    memberId: member.id,
    ownerToken: signAccess({ sub: t.userId, tenantId: t.tenantId, role: "OWNER" }),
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

async function createSentInvoice(token: string): Promise<{
  id: string;
  totalCents: bigint;
}> {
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
        metadata: {
          invoiceId: opts.invoiceId,
          tenantId: opts.tenantId,
        },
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

describe("Story 9.4 — invoice → PAID fans out notifications", () => {
  it("AC1 (manual): full manual payment creates one notification per OWNER+ADMIN; MEMBER excluded", async () => {
    const { tenantId, ownerId, adminId, memberId, ownerToken } = await seedTenant();
    const { id, totalCents } = await createSentInvoice(ownerToken);

    const res = await request(app)
      .post(`/invoices/${id}/payments`)
      .set("Authorization", `Bearer ${ownerToken}`)
      .send({
        amountCents: Number(totalCents),
        method: "UPI",
        paidAt: "2026-04-23T10:00:00.000Z",
      });
    expect(res.status).toBe(201);
    expect(res.body.data.invoiceStatus).toBe("PAID");
    await flushPaymentReceivedEvents();

    const notifications = await rawPrisma().notification.findMany({
      where: { tenantId, type: "INVOICE_PAID" },
    });
    expect(notifications).toHaveLength(2);
    const recipientIds = notifications.map((n) => n.userId).sort();
    expect(recipientIds).toEqual([ownerId, adminId].sort());
    expect(recipientIds).not.toContain(memberId);

    const sample = notifications[0]!;
    expect(sample.title).toMatch(/^Invoice INV-\d{4}-\d{4} paid$/);
    expect(sample.body).toContain("Acme Customer");
    expect(sample.link).toBe(`/invoices/${id}`);
    expect(sample.readAt).toBeNull();
  });

  it("AC1 (Stripe webhook): same invoice → PAID transition fans out the same way", async () => {
    const { tenantId, ownerId, adminId, ownerToken } = await seedTenant();
    const { id, totalCents } = await createSentInvoice(ownerToken);

    const { rawBody, signature } = buildSignedEvent({
      invoiceId: id,
      tenantId,
      amountTotalCents: Number(totalCents),
      paymentIntentId: "pi_test_full_9_4",
    });
    const res = await request(app)
      .post("/webhooks/stripe")
      .set("Content-Type", "application/json")
      .set("stripe-signature", signature)
      .send(rawBody);
    expect(res.status).toBe(200);
    expect(res.body.data.invoiceStatus).toBe("PAID");
    await flushPaymentReceivedEvents();

    const notifications = await rawPrisma().notification.findMany({
      where: { tenantId, type: "INVOICE_PAID" },
    });
    expect(notifications).toHaveLength(2);
    expect(notifications.map((n) => n.userId).sort()).toEqual(
      [ownerId, adminId].sort(),
    );
  });

  it("partial payment that does NOT flip status → zero notifications created", async () => {
    const { tenantId, ownerToken } = await seedTenant();
    const { id, totalCents } = await createSentInvoice(ownerToken);
    const half = Number(totalCents / 2n);

    const res = await request(app)
      .post(`/invoices/${id}/payments`)
      .set("Authorization", `Bearer ${ownerToken}`)
      .send({
        amountCents: half,
        method: "BANK_TRANSFER",
        paidAt: "2026-04-23T10:00:00.000Z",
      });
    expect(res.status).toBe(201);
    expect(res.body.data.invoiceStatus).toBe("SENT");

    const notifications = await rawPrisma().notification.findMany({
      where: { tenantId },
    });
    expect(notifications).toHaveLength(0);
  });
});
