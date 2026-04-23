import Stripe from "stripe";
import { config } from "../../../shared/config.js";
import { AppError } from "../../../shared/errors.js";

let _stripe: Stripe | null = null;

/// Lazy-init so booting without `STRIPE_SECRET_KEY` doesn't crash the API —
/// only Stripe-touching routes throw `STRIPE_NOT_CONFIGURED` when called.
/// Manual payment recording works regardless.
export function stripe(): Stripe {
  if (_stripe) return _stripe;
  if (!config.stripe.secretKey) {
    throw new AppError(
      "STRIPE_NOT_CONFIGURED",
      503,
      "Stripe is not configured on this server. Set STRIPE_SECRET_KEY to enable online payments.",
    );
  }
  // apiVersion pinned to whatever the SDK ships with — Stripe rejects unknown
  // versions, and bumping it is a breaking-change-eligible decision.
  _stripe = new Stripe(config.stripe.secretKey);
  return _stripe;
}

/// Test-only escape hatch. Lets a test toggle `config.stripe.secretKey` and
/// have the lazy getter re-init against the new value. NOT exported through
/// `index.ts`; nothing in production code calls it.
export function _resetStripeForTest(): void {
  _stripe = null;
}

export function stripeWebhookSecret(): string {
  if (!config.stripe.webhookSecret) {
    throw new AppError(
      "STRIPE_NOT_CONFIGURED",
      503,
      "Stripe webhook secret is not configured. Set STRIPE_WEBHOOK_SECRET to verify webhooks.",
    );
  }
  return config.stripe.webhookSecret;
}
