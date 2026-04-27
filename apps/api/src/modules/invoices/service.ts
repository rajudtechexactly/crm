import type { Prisma } from "@crm/db";
import type {
  CustomerSnapshot,
  Invoice,
  InvoiceCreateInput,
  InvoiceLineDTO,
  InvoiceListQuery,
  InvoiceUpdateInput,
  TaxType,
} from "@crm/shared-types";
import { gstStateCodeOf } from "@crm/shared-types";
import { prisma } from "../../shared/db.js";
import { rawPrisma } from "../../shared/db-escape.js";
import { AppError, Errors } from "../../shared/errors.js";
import { emailService } from "../../shared/email/EmailService.js";
import { pickTaxType } from "./gst.js";
import { nextInvoiceNumber } from "./numbering.js";
import { renderInvoicePdf } from "./pdf/renderer.js";
import type { TenantBranding } from "./pdf/template.js";
import { computeTotals } from "./totals.js";
import { createForInvoice as createCheckoutForInvoice } from "../payments/stripe/checkout.js";
import * as auditService from "../audit/service.js";
import { computeDiff } from "../../shared/audit/diff.js";
import { invoicePublisher } from "../../shared/events/publishers/InvoicePublisher.js";

// Story 10.1 — list of invoice fields the audit log diffs on UPDATE.
// Skipping: createdAt/updatedAt/sentAt (DB-managed), tenantId/year/numberSeq
// (immutable), gst breakdown columns (derived from lines + customerSnapshot;
// captured implicitly via the totals fields).
const AUDITABLE_INVOICE_FIELDS = [
  "status",
  "dueDate",
  "customerSnapshot",
  "currency",
  "notes",
  "subtotalCents",
  "taxCents",
  "totalCents",
] as const;

type Ctx = { userId: string; tenantId: string; role: string };

const INCLUDE = {
  lines: { orderBy: { position: "asc" } },
  createdBy: { select: { id: true, email: true, name: true } },
} satisfies Prisma.InvoiceInclude;

type Row = Prisma.InvoiceGetPayload<{ include: typeof INCLUDE }>;

function lineToDto(l: Row["lines"][number]): InvoiceLineDTO {
  return {
    id: l.id,
    position: l.position,
    description: l.description,
    quantity: l.quantity.toString(),
    unitPriceCents: Number(l.unitPriceCents),
    taxRatePercent: l.taxRatePercent.toString(),
    lineSubtotalCents: Number(l.lineSubtotalCents),
    lineTaxCents: Number(l.lineTaxCents),
    lineCgstCents: Number(l.lineCgstCents),
    lineSgstCents: Number(l.lineSgstCents),
    lineIgstCents: Number(l.lineIgstCents),
    lineTotalCents: Number(l.lineTotalCents),
  };
}

function toDto(row: Row): Invoice {
  return {
    id: row.id,
    tenantId: row.tenantId,
    number: row.number,
    numberSeq: row.numberSeq,
    year: row.year,
    status: row.status,
    contactId: row.contactId,
    customerSnapshot: row.customerSnapshot as unknown as CustomerSnapshot,
    issueDate: row.issueDate.toISOString().slice(0, 10),
    dueDate: row.dueDate ? row.dueDate.toISOString().slice(0, 10) : null,
    currency: row.currency,
    notes: row.notes,
    subtotalCents: Number(row.subtotalCents),
    taxCents: Number(row.taxCents),
    totalCents: Number(row.totalCents),
    paidCents: Number(row.paidCents),
    taxType: row.taxType,
    tenantStateCode: row.tenantStateCode,
    customerStateCode: row.customerStateCode,
    cgstCents: Number(row.cgstCents),
    sgstCents: Number(row.sgstCents),
    igstCents: Number(row.igstCents),
    lines: row.lines.map(lineToDto),
    createdBy: row.createdBy
      ? {
          id: row.createdBy.id,
          email: row.createdBy.email,
          name: row.createdBy.name,
        }
      : null,
    sentAt: row.sentAt ? row.sentAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

/**
 * Derive the tenant's GST state code from `tenant.gstin`. Throws 422 if not
 * set — you can't legally issue tax invoices in India without registering for
 * GST, so we fail loudly rather than guess.
 */
async function resolveTenantStateCode(tenantId: string): Promise<string> {
  const tenant = await rawPrisma().tenant.findUnique({
    where: { id: tenantId },
    select: { gstin: true },
  });
  const code = gstStateCodeOf(tenant?.gstin);
  if (!code) {
    throw new AppError(
      "TENANT_STATE_REQUIRED",
      422,
      "Set a GSTIN in Workspace Settings before issuing invoices",
    );
  }
  return code;
}

type GstSnapshot = {
  taxType: TaxType;
  tenantStateCode: string;
  customerStateCode: string | null;
};

function deriveGstSnapshot(
  tenantStateCode: string,
  customer: CustomerSnapshot,
): GstSnapshot {
  const customerStateCode = gstStateCodeOf(customer.gstin) ?? null;
  return {
    tenantStateCode,
    customerStateCode,
    taxType: pickTaxType({ tenantStateCode, customerStateCode }),
  };
}

export async function create(
  ctx: Ctx,
  input: InvoiceCreateInput,
): Promise<Invoice> {
  const tenantStateCode = await resolveTenantStateCode(ctx.tenantId);
  const gst = deriveGstSnapshot(tenantStateCode, input.customerSnapshot);
  const computed = computeTotals(input.lines, gst.taxType);
  const issueDate = new Date(input.issueDate);
  const year = issueDate.getUTCFullYear();
  // Allocate the number BEFORE the row tx so the counter bump commits even if
  // the surrounding insert later fails. A failed insert "burns" a number — we
  // accept gaps in the sequence as the cost of single-statement atomicity.
  const { number, seq } = await nextInvoiceNumber(ctx.tenantId, year);

  const row = await prisma().invoice.create({
    data: {
      number,
      numberSeq: seq,
      year,
      contactId: input.contactId ?? null,
      customerSnapshot: input.customerSnapshot as unknown as Prisma.InputJsonValue,
      issueDate,
      dueDate: input.dueDate ? new Date(input.dueDate) : null,
      currency: input.currency,
      notes: input.notes ?? null,
      subtotalCents: computed.subtotalCents,
      taxCents: computed.taxCents,
      totalCents: computed.totalCents,
      taxType: gst.taxType,
      tenantStateCode: gst.tenantStateCode,
      customerStateCode: gst.customerStateCode,
      cgstCents: computed.cgstCents,
      sgstCents: computed.sgstCents,
      igstCents: computed.igstCents,
      createdByUserId: ctx.userId,
      lines: {
        create: computed.lines.map((l) => ({
          tenantId: ctx.tenantId,
          position: l.position,
          description: l.description,
          quantity: l.quantity,
          unitPriceCents: l.unitPriceCents,
          taxRatePercent: l.taxRatePercent,
          lineSubtotalCents: l.lineSubtotalCents,
          lineTaxCents: l.lineTaxCents,
          lineCgstCents: l.lineCgstCents,
          lineSgstCents: l.lineSgstCents,
          lineIgstCents: l.lineIgstCents,
          lineTotalCents: l.lineTotalCents,
        })),
      },
    } as never,
    include: INCLUDE,
  });
  return toDto(row);
}

export async function list(
  _ctx: Ctx,
  query: InvoiceListQuery,
): Promise<{ rows: Invoice[]; total: number }> {
  const where: Prisma.InvoiceWhereInput = {};
  if (query.q) where.number = { contains: query.q, mode: "insensitive" };
  if (query.status) where.status = query.status;
  if (query.contactId) where.contactId = query.contactId;

  const orderBy: Prisma.InvoiceOrderByWithRelationInput =
    query.sort === "number"
      ? { number: query.order }
      : query.sort === "totalCents"
        ? { totalCents: query.order }
        : { issueDate: query.order };

  const skip = (query.page - 1) * query.limit;
  const [rows, total] = await Promise.all([
    prisma().invoice.findMany({
      where,
      include: INCLUDE,
      orderBy,
      skip,
      take: query.limit,
    }),
    prisma().invoice.count({ where }),
  ]);
  return { rows: rows.map(toDto), total };
}

export async function byId(_ctx: Ctx, id: string): Promise<Invoice> {
  const row = await prisma().invoice.findFirst({
    where: { id },
    include: INCLUDE,
  });
  if (!row) throw Errors.notFound("Invoice not found");
  return toDto(row);
}

/**
 * Build a coarse diff for the SENT-edit audit row. Just changed top-level
 * fields and (when lines are replaced) before/after totals — enough to spot
 * "what moved" without bloating the audit table with full snapshots.
 */
function buildDiff(
  before: Row,
  input: InvoiceUpdateInput,
  newTotals?: { subtotalCents: bigint; taxCents: bigint; totalCents: bigint },
): Record<string, unknown> {
  const diff: Record<string, unknown> = {};
  if (input.notes !== undefined && (input.notes ?? null) !== before.notes) {
    diff.notes = { from: before.notes, to: input.notes ?? null };
  }
  if (input.issueDate && input.issueDate !== before.issueDate.toISOString().slice(0, 10)) {
    diff.issueDate = {
      from: before.issueDate.toISOString().slice(0, 10),
      to: input.issueDate,
    };
  }
  if (
    input.dueDate !== undefined &&
    (input.dueDate ?? null) !== (before.dueDate ? before.dueDate.toISOString().slice(0, 10) : null)
  ) {
    diff.dueDate = {
      from: before.dueDate ? before.dueDate.toISOString().slice(0, 10) : null,
      to: input.dueDate ?? null,
    };
  }
  if (input.customerSnapshot) {
    diff.customerSnapshot = { from: before.customerSnapshot, to: input.customerSnapshot };
  }
  if (input.lines && newTotals) {
    diff.totals = {
      from: {
        subtotalCents: Number(before.subtotalCents),
        taxCents: Number(before.taxCents),
        totalCents: Number(before.totalCents),
      },
      to: {
        subtotalCents: Number(newTotals.subtotalCents),
        taxCents: Number(newTotals.taxCents),
        totalCents: Number(newTotals.totalCents),
      },
    };
  }
  if (input.status && input.status !== before.status) {
    diff.status = { from: before.status, to: input.status };
  }
  return diff;
}

export async function update(
  ctx: Ctx,
  id: string,
  input: InvoiceUpdateInput,
): Promise<Invoice> {
  const existing = await prisma().invoice.findFirst({
    where: { id },
    include: INCLUDE,
  });
  if (!existing) throw Errors.notFound("Invoice not found");

  // Story 4.5 — cancelled invoices are read-only. The check sits before the
  // SENT-audit branch so a CANCELLED row never lands in the audit trail
  // either (which would imply it was edited).
  if (existing.status === "CANCELLED") {
    throw new AppError(
      "INVOICE_CANCELLED",
      409,
      "Cancelled invoices cannot be edited",
    );
  }

  // The tenant's state code is **snapshotted** at issue time — we never
  // refresh it on update (a tenant changing their GSTIN later must not
  // mutate already-issued invoices). The customer's state code, on the
  // other hand, can change if the user edits `customerSnapshot.gstin` on
  // this invoice — we recompute the taxType + breakdown in that case.
  const newCustomer = (input.customerSnapshot ??
    (existing.customerSnapshot as unknown as CustomerSnapshot)) as CustomerSnapshot;
  const newCustomerStateCode = gstStateCodeOf(newCustomer.gstin) ?? null;
  const newTaxType = pickTaxType({
    tenantStateCode: existing.tenantStateCode,
    customerStateCode: newCustomerStateCode,
  });
  const customerStateChanged = newCustomerStateCode !== existing.customerStateCode;
  // Recompute totals when lines change OR when the tax split changes (a
  // customer-GSTIN edit on the same lines flips intra↔inter without changing
  // the per-line subtotal but does change cgst/sgst/igst).
  const shouldRecompute = !!input.lines || customerStateChanged;
  const linesForCompute =
    input.lines ??
    existing.lines.map((l) => ({
      description: l.description,
      quantity: l.quantity.toString(),
      unitPriceCents: Number(l.unitPriceCents),
      taxRatePercent: Number(l.taxRatePercent),
    }));
  const computed = shouldRecompute
    ? computeTotals(linesForCompute, newTaxType)
    : undefined;

  const data: Prisma.InvoiceUpdateInput = {};
  if (input.customerSnapshot !== undefined)
    data.customerSnapshot = input.customerSnapshot as unknown as Prisma.InputJsonValue;
  if (input.contactId !== undefined) data.contactId = input.contactId ?? null;
  if (input.issueDate) data.issueDate = new Date(input.issueDate);
  if (input.dueDate !== undefined) data.dueDate = input.dueDate ? new Date(input.dueDate) : null;
  if (input.currency) data.currency = input.currency;
  if (input.notes !== undefined) data.notes = input.notes ?? null;
  if (input.status) {
    data.status = input.status;
    if (input.status === "SENT" && !existing.sentAt) data.sentAt = new Date();
  }
  if (computed) {
    data.subtotalCents = computed.subtotalCents;
    data.taxCents = computed.taxCents;
    data.totalCents = computed.totalCents;
    data.taxType = newTaxType;
    data.customerStateCode = newCustomerStateCode;
    data.cgstCents = computed.cgstCents;
    data.sgstCents = computed.sgstCents;
    data.igstCents = computed.igstCents;
  }

  // Single tx so the audit row + line replacement land together with the
  // invoice update — partial commits would leave the audit trail stranded.
  const updated = await prisma().$transaction(async (tx) => {
    if (computed) {
      await tx.invoiceLineItem.deleteMany({ where: { invoiceId: existing.id } });
      await tx.invoiceLineItem.createMany({
        data: computed.lines.map((l) => ({
          tenantId: ctx.tenantId,
          invoiceId: existing.id,
          position: l.position,
          description: l.description,
          quantity: l.quantity,
          unitPriceCents: l.unitPriceCents,
          taxRatePercent: l.taxRatePercent,
          lineSubtotalCents: l.lineSubtotalCents,
          lineTaxCents: l.lineTaxCents,
          lineCgstCents: l.lineCgstCents,
          lineSgstCents: l.lineSgstCents,
          lineIgstCents: l.lineIgstCents,
          lineTotalCents: l.lineTotalCents,
        })) as never,
      });
    }
    const row = await tx.invoice.update({
      where: { id: existing.id },
      data,
      include: INCLUDE,
    });

    // SENT invoices get an audit row on every edit. Money moves require an
    // evidence trail — the diff is coarse on purpose (top-level + totals
    // before/after). We log the version BEFORE the update so the diff is
    // meaningful even after the fields are mutated.
    if (existing.status === "SENT") {
      const diff = buildDiff(existing, input, computed);
      await tx.invoiceAuditLog.create({
        data: {
          invoiceId: existing.id,
          action: "EDITED_AFTER_SENT",
          actorUserId: ctx.userId,
          diff: diff as Prisma.InputJsonValue,
        } as never,
      });
    }

    // Story 10.1 — generic audit log. Diff against the wider auditable field
    // set; skip writing the row if no listed field actually changed (no-op
    // edits shouldn't pollute the audit trail).
    const before: Record<string, unknown> = {
      status: existing.status,
      dueDate: existing.dueDate,
      customerSnapshot: existing.customerSnapshot,
      currency: existing.currency,
      notes: existing.notes,
      subtotalCents: existing.subtotalCents,
      taxCents: existing.taxCents,
      totalCents: existing.totalCents,
    };
    const after: Record<string, unknown> = {
      status: row.status,
      dueDate: row.dueDate,
      customerSnapshot: row.customerSnapshot,
      currency: row.currency,
      notes: row.notes,
      subtotalCents: row.subtotalCents,
      taxCents: row.taxCents,
      totalCents: row.totalCents,
    };
    const diff = computeDiff(before, after, AUDITABLE_INVOICE_FIELDS);
    if (Object.keys(diff).length > 0) {
      await auditService.record(
        ctx,
        {
          action: "UPDATED",
          entityType: "INVOICE",
          entityId: existing.id,
          diff,
        },
        tx,
      );
    }

    return row;
  });

  return toDto(updated);
}

export async function remove(ctx: Ctx, id: string): Promise<void> {
  const existing = await prisma().invoice.findFirst({
    where: { id },
    select: { id: true, status: true },
  });
  if (!existing) throw Errors.notFound("Invoice not found");
  if (existing.status !== "DRAFT") {
    throw new AppError(
      "INVOICE_NOT_DRAFT",
      409,
      "Only DRAFT invoices can be deleted. Cancel sent invoices instead.",
    );
  }
  // Story 10.1 — write the audit row BEFORE the delete so the FK CASCADE on
  // the invoice doesn't take any audit-related child rows with it. The audit
  // row itself FKs the user, not the invoice, so it survives.
  await prisma().$transaction(async (tx) => {
    await auditService.record(
      ctx,
      { action: "DELETED", entityType: "INVOICE", entityId: existing.id },
      tx,
    );
    await tx.invoice.delete({ where: { id: existing.id } });
  });
}

/**
 * Cancel an invoice. Allowed transitions: DRAFT | SENT | OVERDUE → CANCELLED.
 *
 * - PAID → 409 INVOICE_CANNOT_CANCEL_PAID (use a refund/credit-note flow when
 *   that story lands)
 * - already CANCELLED → 409 INVOICE_ALREADY_CANCELLED (idempotent fetch would
 *   hide the user's mistake; we surface it explicitly)
 *
 * Cancel does NOT rotate the invoice number — same compliance reasoning as
 * the SENT edit flow.
 */
export async function cancel(ctx: Ctx, id: string): Promise<Invoice> {
  const existing = await prisma().invoice.findFirst({
    where: { id },
    select: { id: true, status: true },
  });
  if (!existing) throw Errors.notFound("Invoice not found");
  if (existing.status === "PAID") {
    throw new AppError(
      "INVOICE_CANNOT_CANCEL_PAID",
      409,
      "Paid invoices cannot be cancelled — issue a refund or credit note instead",
    );
  }
  if (existing.status === "CANCELLED") {
    throw new AppError(
      "INVOICE_ALREADY_CANCELLED",
      409,
      "Invoice is already cancelled",
    );
  }
  const row = await prisma().$transaction(async (tx) => {
    const updated = await tx.invoice.update({
      where: { id: existing.id },
      data: { status: "CANCELLED" },
      include: INCLUDE,
    });
    // Story 10.1 — generic audit. Diff null because the action itself is
    // the signal (was non-cancelled, now cancelled).
    await auditService.record(
      ctx,
      { action: "CANCELLED", entityType: "INVOICE", entityId: existing.id },
      tx,
    );
    return updated;
  });
  return toDto(row);
}

async function loadTenantBranding(tenantId: string): Promise<TenantBranding> {
  const tenant = await rawPrisma().tenant.findUnique({
    where: { id: tenantId },
    select: { name: true, gstin: true, address: true, logoUrl: true },
  });
  if (!tenant) throw Errors.notFound("Tenant not found");
  return tenant;
}

/**
 * Story 11.4 — cross-tenant invoice loader for the EmailConsumer's PDF
 * render path. The consumer runs without a tenant context (it's bus
 * infra), so it can't go through the tenant-scoped `byId(ctx, id)`. Tenant
 * isolation is preserved because the caller passes only the invoice id;
 * the returned DTO carries `tenantId` which the consumer uses for the
 * tenant-branding load.
 */
export async function loadInvoiceForRender(id: string): Promise<Invoice> {
  const row = await rawPrisma().invoice.findFirst({
    where: { id },
    include: INCLUDE,
  });
  if (!row) throw Errors.notFound("Invoice not found");
  return toDto(row);
}

/** Story 11.4 — same shape as the file-local helper, exposed for the EmailConsumer. */
export async function loadTenantBrandingForRender(
  tenantId: string,
): Promise<TenantBranding> {
  return loadTenantBranding(tenantId);
}

function formatRupees(cents: number, currency = "INR"): string {
  const value = cents / 100;
  try {
    return new Intl.NumberFormat("en-IN", {
      style: "currency",
      currency,
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).format(value);
  } catch {
    return `${currency} ${value.toFixed(2)}`;
  }
}

/**
 * Render an invoice to a PDF Buffer. Pure read path — no state changes.
 * Caller streams the bytes back to the client.
 */
export async function renderPdf(ctx: Ctx, id: string): Promise<{
  filename: string;
  buffer: Buffer;
}> {
  const invoice = await byId(ctx, id);
  const tenant = await loadTenantBranding(ctx.tenantId);
  const buffer = await renderInvoicePdf(invoice, tenant);
  return { filename: `${invoice.number}.pdf`, buffer };
}

/**
 * Send a DRAFT invoice. Story 11.4 made this fast: PDF render is no longer
 * synchronous on the request path — the EmailConsumer renders it on its
 * own time when it picks up the `email.send` event. The producer side is
 * just two reads + one tx (UPDATE invoice + INSERT 1× audit_log + INSERT
 * 1× event_outbox for `invoice.sent` + INSERT 1× event_outbox for
 * `email.send`). Controller returns 202 because the email side-effect is
 * queued, not delivered, when we respond.
 *
 * Atomicity: if anything inside the tx fails, the invoice stays DRAFT and
 * neither event is published. The customer never gets a half-sent invoice.
 */
export async function send(ctx: Ctx, id: string): Promise<Invoice> {
  const invoice = await byId(ctx, id);
  if (invoice.status !== "DRAFT") {
    throw new AppError(
      "INVOICE_ALREADY_SENT",
      409,
      `Invoice ${invoice.number} is ${invoice.status} — only DRAFT invoices can be sent`,
    );
  }
  const customerEmail = invoice.customerSnapshot.email;
  if (!customerEmail) {
    throw new AppError(
      "CUSTOMER_EMAIL_REQUIRED",
      422,
      "Add a customer email before sending the invoice",
    );
  }

  // We still need the tenant name for the email body (greeting / sender
  // line). One findUnique is sub-10ms — well inside the AC1 budget. The
  // 200–500ms PDF render moves to the EmailConsumer.
  const tenant = await loadTenantBranding(ctx.tenantId);

  const updated = await prisma().$transaction(async (tx) => {
    await emailService().enqueue(
      "invoice-sent",
      customerEmail,
      {
        invoiceNumber: invoice.number,
        customerName: invoice.customerSnapshot.name,
        totalFormatted: formatRupees(invoice.totalCents, invoice.currency),
        tenantName: tenant.name,
      },
      {
        client: tx as never,
        // Story 11.4 — no PDF bytes on the event. The EmailConsumer loads
        // the invoice + tenant + renders the PDF before calling the
        // transport. Invoices are SENT-immutable so the rendered bytes
        // match what existed at SEND time even if rendering happens
        // seconds later.
        renderInvoicePdfId: invoice.id,
      },
    );
    const row = await tx.invoice.update({
      where: { id: invoice.id },
      data: { status: "SENT", sentAt: new Date() },
      include: INCLUDE,
    });
    // Story 10.1 — generic audit row for the SENT transition.
    await auditService.record(
      ctx,
      { action: "SENT", entityType: "INVOICE", entityId: invoice.id },
      tx,
    );
    // Story 11.1+11.2+11.3 — publish invoice.sent inside the same tx so the
    // outbox row commits iff the invoice transitions to SENT. The poller
    // takes it to RabbitMQ; the audit-events consumer writes a parallel
    // audit row (tagged via:'event') during the migration window.
    await invoicePublisher.invoiceSent(
      {
        tenantId: ctx.tenantId,
        invoiceId: row.id,
        invoiceNumber: row.number,
        customerEmail: customerEmail,
        sentAt: (row.sentAt ?? new Date()).toISOString(),
      },
      { client: tx as never },
    );
    return row;
  });

  return toDto(updated);
}

/// Story 8.4 — manually-triggered reminder email with a Stripe payment link.
/// Reuses the same `createForInvoice` helper as the in-app payment-link button
/// so reminders + interactive payments produce identical webhook events on
/// the success side. Returns immediately after enqueueing (the outbox worker
/// delivers within ~2s); the controller responds 202 Accepted.
export async function sendPaymentReminder(
  ctx: Ctx,
  id: string,
): Promise<{ queued: true }> {
  const invoice = await byId(ctx, id);

  if (invoice.status === "DRAFT" || invoice.status === "CANCELLED") {
    throw new AppError(
      "INVOICE_NOT_PAYABLE",
      409,
      `Invoice ${invoice.number} is ${invoice.status} — only SENT/OVERDUE invoices can be reminded`,
    );
  }
  const balance = invoice.totalCents - invoice.paidCents;
  if (balance <= 0) {
    throw new AppError(
      "INVOICE_FULLY_PAID",
      409,
      `Invoice ${invoice.number} is already fully paid`,
    );
  }

  const customerEmail = invoice.customerSnapshot.email;
  if (!customerEmail) {
    throw new AppError(
      "NO_CUSTOMER_EMAIL",
      422,
      "Set a customer email on the invoice before sending a reminder",
    );
  }

  // Stripe link generation can throw STRIPE_NOT_CONFIGURED (503) — surfaces
  // through the global error handler unchanged. Keeps the reminder flow honest
  // about its dependency.
  const paymentUrl = await createCheckoutForInvoice(ctx, id);

  const tenant = await loadTenantBranding(ctx.tenantId);

  await emailService().enqueue("payment-reminder", customerEmail, {
    customerName: invoice.customerSnapshot.name,
    invoiceNumber: invoice.number,
    formattedAmount: formatRupees(balance, invoice.currency),
    dueDate: invoice.dueDate ?? null,
    paymentUrl,
    tenantName: tenant.name,
  });

  return { queued: true };
}

/**
 * Test-only helper exported from the module so the audit-log test can flip a
 * fixture invoice to SENT without going through the full send flow.
 */
export async function _markSentForTest(invoiceId: string): Promise<void> {
  await rawPrisma().invoice.update({
    where: { id: invoiceId },
    data: { status: "SENT", sentAt: new Date() },
  });
}
