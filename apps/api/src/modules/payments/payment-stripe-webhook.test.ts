import { afterEach, beforeEach, describe, expect, it } from "vitest";
import crypto from "node:crypto";
import request from "supertest";
import { createApp } from "../../app.js";
import { rawPrisma } from "../../shared/db-escape.js";
import { signAccess } from "../../shared/jwt.js";
import { createWithOwner } from "../tenants/repo.js";
import { config } from "../../shared/config.js";
import { _resetStripeForTest } from "./stripe/client.js";

const app = createApp();
const TEST_WEBHOOK_SECRET = "whsec_test_payment_8_1_8_2";

const originalSecretKey = config.stripe.secretKey;
const originalWebhookSecret = config.stripe.webhookSecret;
beforeEach(() => {
  // The webhook handler doesn't construct a Stripe REST client until/unless it
  // calls a REST method. constructEvent is a static helper on the SDK class
  // that only needs the webhook secret — but our lazy `stripe()` getter
  // throws STRIPE_NOT_CONFIGURED unless secretKey is set, and we reach it
  // when calling `stripe().webhooks.constructEvent`. So set both.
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

async function createSentInvoice(
  token: string,
): Promise<{ id: string; totalCents: bigint }> {
  const res = await request(app)
    .post("/invoices")
    .set("Authorization", `Bearer ${token}`)
    .send(minimalBody);
  const id = res.body.data.id as string;
  await rawPrisma().invoice.update({ where: { id }, data: { status: "SENT" } });
  const inv = await rawPrisma().invoice.findUnique({
    where: { id },
    select: { totalCents: true },
  });
  return { id, totalCents: inv!.totalCents };
}

/// Build a fake checkout.session.completed event + sign it with the same
/// scheme Stripe uses (HMAC-SHA256 over `${timestamp}.${rawBody}`). Lets us
/// drive constructEvent end-to-end without touching the real Stripe API.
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

describe("POST /webhooks/stripe", () => {
  it("AC4: valid signed checkout.session.completed → 200, payment row created, invoice flipped to PAID", async () => {
    const { tenantId, token } = await seedAuthed();
    const { id, totalCents } = await createSentInvoice(token);

    const { rawBody, signature } = buildSignedEvent({
      invoiceId: id,
      tenantId,
      amountTotalCents: Number(totalCents),
      paymentIntentId: "pi_test_full",
    });

    const res = await request(app)
      .post("/webhooks/stripe")
      .set("Content-Type", "application/json")
      .set("stripe-signature", signature)
      .send(rawBody);

    expect(res.status).toBe(200);
    expect(res.body.data.invoiceStatus).toBe("PAID");

    const payments = await rawPrisma().payment.findMany({
      where: { invoiceId: id },
    });
    expect(payments).toHaveLength(1);
    expect(payments[0]!.method).toBe("STRIPE");
    expect(payments[0]!.externalProvider).toBe("stripe");
    expect(payments[0]!.externalId).toBe("pi_test_full");
    expect(payments[0]!.recordedByUserId).toBeNull();

    const invoice = await rawPrisma().invoice.findUnique({ where: { id } });
    expect(invoice!.status).toBe("PAID");
    expect(invoice!.paidCents).toBe(totalCents);
  });

  it("AC5: invalid signature → 400 INVALID_SIGNATURE; zero payment rows", async () => {
    const { tenantId, token } = await seedAuthed();
    const { id, totalCents } = await createSentInvoice(token);
    const { rawBody } = buildSignedEvent({
      invoiceId: id,
      tenantId,
      amountTotalCents: Number(totalCents),
      paymentIntentId: "pi_test_bad_sig",
    });

    const res = await request(app)
      .post("/webhooks/stripe")
      .set("Content-Type", "application/json")
      .set("stripe-signature", "t=123,v1=deadbeef") // wrong sig
      .send(rawBody);

    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("INVALID_SIGNATURE");

    const payments = await rawPrisma().payment.findMany({ where: { invoiceId: id } });
    expect(payments).toHaveLength(0);

    const invoice = await rawPrisma().invoice.findUnique({ where: { id } });
    expect(invoice!.status).toBe("SENT"); // unchanged
    expect(invoice!.paidCents).toBe(0n);
  });

  it("missing stripe-signature header → 400 INVALID_SIGNATURE", async () => {
    const res = await request(app)
      .post("/webhooks/stripe")
      .set("Content-Type", "application/json")
      .send("{}");
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("INVALID_SIGNATURE");
  });

  it("idempotency: duplicate event with same payment_intent → 200, no second payment row", async () => {
    const { tenantId, token } = await seedAuthed();
    const { id, totalCents } = await createSentInvoice(token);

    const sharedPI = "pi_test_dupe";
    const first = buildSignedEvent({
      invoiceId: id,
      tenantId,
      amountTotalCents: Number(totalCents),
      paymentIntentId: sharedPI,
    });
    const second = buildSignedEvent({
      invoiceId: id,
      tenantId,
      amountTotalCents: Number(totalCents),
      paymentIntentId: sharedPI,
    });

    const r1 = await request(app)
      .post("/webhooks/stripe")
      .set("Content-Type", "application/json")
      .set("stripe-signature", first.signature)
      .send(first.rawBody);
    expect(r1.status).toBe(200);
    expect(r1.body.data.alreadyApplied).toBe(false);

    const r2 = await request(app)
      .post("/webhooks/stripe")
      .set("Content-Type", "application/json")
      .set("stripe-signature", second.signature)
      .send(second.rawBody);
    expect(r2.status).toBe(200);
    expect(r2.body.data.alreadyApplied).toBe(true);

    const payments = await rawPrisma().payment.findMany({ where: { invoiceId: id } });
    expect(payments).toHaveLength(1);

    const invoice = await rawPrisma().invoice.findUnique({ where: { id } });
    expect(invoice!.status).toBe("PAID");
    expect(invoice!.paidCents).toBe(totalCents); // not 2x
  });

  it("event for unknown invoice → 200 ignored (don't make Stripe retry forever)", async () => {
    const { rawBody, signature } = buildSignedEvent({
      invoiceId: "00000000-0000-0000-0000-000000000000",
      tenantId: "00000000-0000-0000-0000-000000000000",
      amountTotalCents: 100,
      paymentIntentId: "pi_test_ghost",
    });

    const res = await request(app)
      .post("/webhooks/stripe")
      .set("Content-Type", "application/json")
      .set("stripe-signature", signature)
      .send(rawBody);
    expect(res.status).toBe(200);
    expect(res.body.data.ignored).toBe(true);
  });
});
