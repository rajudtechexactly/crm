import { prisma } from "../../../shared/db.js";
import { config } from "../../../shared/config.js";
import { AppError, Errors } from "../../../shared/errors.js";
import { stripe } from "./client.js";

type Ctx = { userId: string; tenantId: string; role: string };

/// Stripe expects `unit_amount` in the smallest currency unit (paise for INR,
/// cents for USD) — exactly what we already store in `valueCents`. No math.
export async function createForInvoice(ctx: Ctx, invoiceId: string): Promise<string> {
  const invoice = await prisma().invoice.findFirst({
    where: { id: invoiceId },
    select: {
      id: true,
      number: true,
      status: true,
      currency: true,
      totalCents: true,
      paidCents: true,
    },
  });
  if (!invoice) throw Errors.notFound("Invoice not found");
  if (invoice.status === "DRAFT") {
    throw new AppError(
      "INVOICE_NOT_PAYABLE",
      409,
      "DRAFT invoices have no payment link — send the invoice first",
    );
  }
  if (invoice.status === "CANCELLED") {
    throw new AppError(
      "INVOICE_NOT_PAYABLE",
      409,
      "Cancelled invoices have no payment link",
    );
  }

  const balance = invoice.totalCents - invoice.paidCents;
  if (balance <= 0n) {
    throw new AppError(
      "INVOICE_FULLY_PAID",
      409,
      "Invoice is already fully paid",
    );
  }

  // BigInt → Number is safe — the largest realistic invoice fits in JS safe-int
  // range (Stripe itself caps unit_amount at 99999999, well below 2^53).
  const unitAmount = Number(balance);

  const session = await stripe().checkout.sessions.create({
    mode: "payment",
    payment_method_types: ["card"],
    line_items: [
      {
        price_data: {
          currency: invoice.currency.toLowerCase(),
          product_data: { name: `Invoice ${invoice.number}` },
          unit_amount: unitAmount,
        },
        quantity: 1,
      },
    ],
    metadata: {
      invoiceId: invoice.id,
      tenantId: ctx.tenantId,
    },
    // payment_intent_data.metadata is what flows to the webhook event's
    // `data.object` for charge events — duplicate so either path resolves.
    payment_intent_data: {
      metadata: { invoiceId: invoice.id, tenantId: ctx.tenantId },
    },
    success_url: `${config.appUrl}/invoices/${invoice.id}?paid=1`,
    cancel_url: `${config.appUrl}/invoices/${invoice.id}`,
  });

  if (!session.url) {
    throw new AppError(
      "STRIPE_NO_URL",
      502,
      "Stripe did not return a checkout URL",
    );
  }
  return session.url;
}
