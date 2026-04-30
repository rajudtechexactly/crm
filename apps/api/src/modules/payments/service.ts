import type { Prisma } from "@crm/db";
import type {
  PaymentDTO,
  PaymentMethod,
  PaymentRecordInput,
  PaymentStatus,
} from "@crm/shared-types";
import { prisma } from "../../shared/db.js";
import { rawPrisma } from "../../shared/db-escape.js";
import { AppError, Errors } from "../../shared/errors.js";
import * as auditService from "../audit/service.js";
import { paymentPublisher } from "../../shared/events/publishers/PaymentPublisher.js";

type Ctx = { userId: string; tenantId: string; role: string };

const PAYMENT_SELECT = {
  id: true,
  invoiceId: true,
  amountCents: true,
  currency: true,
  method: true,
  status: true,
  externalProvider: true,
  externalId: true,
  reference: true,
  note: true,
  paidAt: true,
  recordedByUserId: true,
  createdAt: true,
} satisfies Prisma.PaymentSelect;

type Row = Prisma.PaymentGetPayload<{ select: typeof PAYMENT_SELECT }>;

function toDto(row: Row): PaymentDTO {
  return {
    id: row.id,
    invoiceId: row.invoiceId,
    amountCents: row.amountCents.toString(),
    currency: row.currency,
    method: row.method as PaymentMethod,
    status: row.status as PaymentStatus,
    externalProvider: row.externalProvider,
    externalId: row.externalId,
    reference: row.reference,
    note: row.note,
    paidAt: row.paidAt.toISOString(),
    recordedByUserId: row.recordedByUserId,
    createdAt: row.createdAt.toISOString(),
  };
}

const PAYABLE_STATUSES = new Set(["SENT", "OVERDUE", "PAID"]);

type RecordInput = {
  invoiceId: string;
  amountCents: bigint;
  currency: string;
  method: PaymentMethod;
  paidAt: Date;
  externalProvider?: string | null;
  externalId?: string | null;
  reference?: string | null;
  note?: string | null;
  recordedByUserId: string | null;
};

export type RecordPaymentResult =
  | { alreadyApplied: true; payment: PaymentDTO; invoiceStatus: string }
  | { alreadyApplied: false; payment: PaymentDTO; invoiceStatus: string };

/// Single write path for every payment. Manual entries + Stripe webhook
/// dispatch into here; the function owns the gating + idempotency + status
/// flip so the two surfaces can never drift.
export async function recordPayment(
  ctx: Ctx,
  input: RecordInput,
): Promise<RecordPaymentResult> {
  const invoice = await prisma().invoice.findFirst({
    where: { id: input.invoiceId },
    select: {
      id: true,
      status: true,
      totalCents: true,
      paidCents: true,
      currency: true,
      number: true,
      customerSnapshot: true,
    },
  });
  if (!invoice) throw Errors.notFound("Invoice not found");
  if (!PAYABLE_STATUSES.has(invoice.status)) {
    throw new AppError(
      "INVOICE_NOT_PAYABLE",
      409,
      `Invoice in status ${invoice.status} cannot accept payments`,
    );
  }

  // External-id idempotency. The partial unique index `(external_provider,
  // external_id) WHERE external_id IS NOT NULL` guarantees no race between
  // concurrent retries — second arrival raises P2002, which we map to
  // "already applied" and short-circuit.
  if (input.externalId) {
    const dupe = await prisma().payment.findFirst({
      where: {
        externalProvider: input.externalProvider ?? undefined,
        externalId: input.externalId,
      },
      select: PAYMENT_SELECT,
    });
    if (dupe) {
      return {
        alreadyApplied: true,
        payment: toDto(dupe),
        invoiceStatus: invoice.status,
      };
    }
  }

  type TxOk = { duplicate: false; payment: Row; invoiceStatus: string };
  type TxDup = { duplicate: true; payment: Row };
  const result: TxOk | TxDup = await prisma().$transaction(async (tx) => {
    let created: Row;
    try {
      created = await tx.payment.create({
        data: {
          invoiceId: input.invoiceId,
          amountCents: input.amountCents,
          currency: input.currency,
          method: input.method,
          status: "SUCCEEDED",
          externalProvider: input.externalProvider ?? null,
          externalId: input.externalId ?? null,
          reference: input.reference ?? null,
          note: input.note ?? null,
          paidAt: input.paidAt,
          recordedByUserId: input.recordedByUserId,
        } as never,
        select: PAYMENT_SELECT,
      });
    } catch (err) {
      // P2002 — race lost on the (external_provider, external_id) unique index.
      // Look up the row that beat us and treat as already-applied.
      if (
        err &&
        typeof err === "object" &&
        "code" in err &&
        (err as { code: string }).code === "P2002" &&
        input.externalId
      ) {
        const winner = await prisma().payment.findFirst({
          where: {
            externalProvider: input.externalProvider ?? undefined,
            externalId: input.externalId,
          },
          select: PAYMENT_SELECT,
        });
        if (!winner) throw err;
        return { duplicate: true, payment: winner } satisfies TxDup;
      }
      throw err;
    }

    const newPaid = invoice.paidCents + input.amountCents;
    const newStatus = newPaid >= invoice.totalCents ? "PAID" : invoice.status;
    await tx.invoice.update({
      where: { id: invoice.id },
      data: { paidCents: newPaid, status: newStatus },
    });
    // Story 13.1+13.2 — fan-out is now event-driven. Publish a
    // `payment.received` event to `event_outbox` (inside the same tx so the
    // outbox row commits with the payment). The notification consumer
    // (`notification-fanout`) drains the bus and fans out to in-app + email
    // + SMS + WS push per user prefs. Only fires on the transition
    // (was non-PAID, now PAID).
    if (newStatus === "PAID" && invoice.status !== "PAID") {
      const customerName =
        (invoice.customerSnapshot as { name?: string } | null)?.name ?? null;
      await paymentPublisher.paymentReceived(
        {
          tenantId: ctx.tenantId,
          paymentId: created.id,
          invoiceId: invoice.id,
          invoiceNumber: invoice.number,
          invoiceTotalCents: invoice.totalCents.toString(),
          invoiceCurrency: invoice.currency,
          customerName,
          paidAt: new Date().toISOString(),
        },
        { client: tx as never },
      );
    }
    // Story 10.1 — generic audit row for the payment record. Stripe webhook
    // path has no human actor: pass null overrides explicitly. Metadata
    // captures provider details for the listing UI.
    const isWebhook = input.recordedByUserId === null;
    await auditService.record(
      ctx,
      {
        action: "RECORDED",
        entityType: "PAYMENT",
        entityId: created.id,
        actorUserIdOverride: isWebhook ? null : ctx.userId,
        actorRoleOverride: isWebhook ? null : undefined,
        metadata: {
          invoiceId: invoice.id,
          method: input.method,
          amountCents: input.amountCents.toString(),
          externalProvider: input.externalProvider ?? null,
          externalId: input.externalId ?? null,
        },
      },
      tx,
    );
    return {
      duplicate: false,
      payment: created,
      invoiceStatus: newStatus,
    } satisfies TxOk;
  });

  if (result.duplicate) {
    return {
      alreadyApplied: true,
      payment: toDto(result.payment),
      invoiceStatus: invoice.status,
    };
  }
  return {
    alreadyApplied: false,
    payment: toDto(result.payment),
    invoiceStatus: result.invoiceStatus,
  };
}

export async function listForInvoice(
  _ctx: Ctx,
  invoiceId: string,
): Promise<PaymentDTO[]> {
  const invoice = await prisma().invoice.findFirst({
    where: { id: invoiceId },
    select: { id: true },
  });
  if (!invoice) throw Errors.notFound("Invoice not found");

  const rows = await prisma().payment.findMany({
    where: { invoiceId },
    orderBy: { paidAt: "desc" },
    select: PAYMENT_SELECT,
  });
  return rows.map(toDto);
}

/// Convenience wrapper for manual entries — takes the user-facing payload
/// shape and forwards to `recordPayment`.
export async function recordManual(
  ctx: Ctx,
  invoiceId: string,
  input: PaymentRecordInput,
): Promise<RecordPaymentResult> {
  // Manual records go through the scoped client — invoice belongs to the
  // tenant or 404. Then we just lift the currency from it.
  const invoice = await prisma().invoice.findFirst({
    where: { id: invoiceId },
    select: { currency: true },
  });
  if (!invoice) throw Errors.notFound("Invoice not found");

  return recordPayment(ctx, {
    invoiceId,
    amountCents: BigInt(input.amountCents),
    currency: invoice.currency,
    method: input.method,
    paidAt: new Date(input.paidAt),
    reference: input.reference ?? null,
    note: input.note ?? null,
    recordedByUserId: ctx.userId,
  });
}

/// Story 8.3 — bundle the data the receipt PDF needs in one tenant-scoped
/// load. Includes the invoice's frozen `customerSnapshot` so the receipt
/// matches what was billed at issue time, even if the live contact has
/// since been renamed.
export type ReceiptData = {
  payment: PaymentDTO;
  invoice: {
    id: string;
    number: string;
    currency: string;
    customerSnapshot: unknown;
    totalCents: string;
  };
  tenant: {
    name: string;
    gstin: string | null;
    address: string | null;
    logoUrl: string | null;
  };
};

export async function getReceiptData(
  ctx: Ctx,
  paymentId: string,
): Promise<ReceiptData> {
  const payment = await prisma().payment.findFirst({
    where: { id: paymentId },
    select: {
      ...PAYMENT_SELECT,
      invoice: {
        select: {
          id: true,
          number: true,
          currency: true,
          customerSnapshot: true,
          totalCents: true,
        },
      },
    },
  });
  if (!payment) throw Errors.notFound("Payment not found");

  // Tenant lookup is non-scoped (Tenant isn't in TENANT_SCOPED_MODELS); we
  // already proved tenancy via the scoped Payment.findFirst above.
  const tenant = await prisma().tenant.findUnique({
    where: { id: ctx.tenantId },
    select: { name: true, gstin: true, address: true, logoUrl: true },
  });
  if (!tenant) throw Errors.notFound("Tenant not found");

  return {
    payment: toDto(payment),
    invoice: {
      id: payment.invoice.id,
      number: payment.invoice.number,
      currency: payment.invoice.currency,
      customerSnapshot: payment.invoice.customerSnapshot,
      totalCents: payment.invoice.totalCents.toString(),
    },
    tenant,
  };
}

/// Cross-tenant by design — used by the Stripe webhook to look up an invoice
/// before establishing tenant context. Returns the invoice's tenantId so the
/// caller can `runInTenantContext` and call `recordPayment`.
export async function findInvoiceTenantUnscoped(
  invoiceId: string,
): Promise<{ tenantId: string; currency: string } | null> {
  const inv = await rawPrisma().invoice.findUnique({
    where: { id: invoiceId },
    select: { tenantId: true, currency: true },
  });
  return inv ? { tenantId: inv.tenantId, currency: inv.currency } : null;
}
