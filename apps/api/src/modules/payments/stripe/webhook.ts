import type { Request, Response } from "express";
import type Stripe from "stripe";
import { logger } from "../../../shared/logger.js";
import { runInTenantContext } from "../../../shared/tenantContext.js";
import { recordPayment, findInvoiceTenantUnscoped } from "../service.js";
import { stripe, stripeWebhookSecret } from "./client.js";

/// Public, signature-verified webhook handler. Mounted at POST /webhooks/stripe
/// in app.ts using `express.raw({ type: 'application/json' })` BEFORE
/// `express.json()` — `constructEvent` HMAC-verifies against the raw body
/// bytes, so any whitespace re-stringify breaks the signature.
///
/// Cross-tenant by design: Stripe doesn't carry our auth. We:
///   1. Verify signature → 400 INVALID_SIGNATURE on failure (no row written).
///   2. Pull invoiceId/tenantId from event metadata.
///   3. Look up the invoice cross-tenant via rawPrisma to confirm + lift currency.
///   4. runInTenantContext to set ALS, then call recordPayment — which uses
///      the partial unique index for DB-level idempotency on retries.
export async function handleStripeWebhook(
  req: Request,
  res: Response,
): Promise<void> {
  const sig = req.header("stripe-signature");
  if (!sig) {
    res.status(400).json({
      success: false,
      error: { code: "INVALID_SIGNATURE", message: "Missing stripe-signature header" },
    });
    return;
  }

  let event: Stripe.Event;
  try {
    // req.body is a Buffer because of express.raw() — exactly what Stripe wants.
    event = stripe().webhooks.constructEvent(
      req.body as Buffer,
      sig,
      stripeWebhookSecret(),
    );
  } catch (err) {
    logger.warn({ err }, "stripe webhook signature verification failed");
    res.status(400).json({
      success: false,
      error: {
        code: "INVALID_SIGNATURE",
        message: "Webhook signature verification failed",
      },
    });
    return;
  }

  // Stripe sends MANY event types. We only care about successful checkouts in
  // P1; everything else gets a 2xx so Stripe stops retrying.
  if (event.type !== "checkout.session.completed") {
    logger.info({ type: event.type, id: event.id }, "stripe event ignored");
    res.status(200).json({ success: true, data: { ignored: true } });
    return;
  }

  const session = event.data.object as Stripe.Checkout.Session;
  const invoiceId = session.metadata?.invoiceId;
  const tenantHint = session.metadata?.tenantId;
  const externalId =
    typeof session.payment_intent === "string"
      ? session.payment_intent
      : (session.payment_intent?.id ?? null);
  const amountTotal = session.amount_total;
  const currency = session.currency;

  if (!invoiceId || !externalId || amountTotal == null || !currency) {
    logger.warn(
      { eventId: event.id, invoiceId, externalId, amountTotal, currency },
      "stripe webhook missing required fields",
    );
    res.status(400).json({
      success: false,
      error: {
        code: "WEBHOOK_PAYLOAD_INVALID",
        message: "Missing invoiceId / payment_intent / amount on event",
      },
    });
    return;
  }

  const invoice = await findInvoiceTenantUnscoped(invoiceId);
  if (!invoice) {
    // Don't 4xx — that would make Stripe retry forever. Log + 200.
    logger.warn(
      { eventId: event.id, invoiceId },
      "stripe webhook references unknown invoice",
    );
    res.status(200).json({ success: true, data: { ignored: true } });
    return;
  }

  // Cross-check: if metadata.tenantId disagrees with the invoice's actual
  // tenant, treat as suspicious and ignore (logs for investigation).
  if (tenantHint && tenantHint !== invoice.tenantId) {
    logger.warn(
      { eventId: event.id, invoiceId, tenantHint, actual: invoice.tenantId },
      "stripe webhook tenant mismatch",
    );
    res.status(200).json({ success: true, data: { ignored: true } });
    return;
  }

  const ctxValue = {
    tenantId: invoice.tenantId,
    userId: "00000000-0000-0000-0000-000000000000",
    role: "OWNER",
  };
  const result = await runInTenantContext(ctxValue, () =>
    recordPayment(ctxValue, {
      invoiceId,
      amountCents: BigInt(amountTotal),
      currency: currency.toUpperCase(),
      method: "STRIPE",
      paidAt: new Date(),
      externalProvider: "stripe",
      externalId,
      reference: session.id,
      recordedByUserId: null,
    }),
  );

  res.status(200).json({
    success: true,
    data: {
      paymentId: result.payment.id,
      alreadyApplied: result.alreadyApplied,
      invoiceStatus: result.invoiceStatus,
    },
  });
}
