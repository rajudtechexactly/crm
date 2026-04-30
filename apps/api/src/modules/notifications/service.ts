import type { Prisma } from "@crm/db";
import type {
  MarkAllReadResult,
  Notification as NotificationDTO,
  NotificationType,
  UnreadCountResult,
} from "@crm/shared-types";
import { prisma, type ExtendedTx } from "../../shared/db.js";
import { rawPrisma } from "../../shared/db-escape.js";
import { Errors } from "../../shared/errors.js";
import { emailService } from "../../shared/email/EmailService.js";
import { smsService } from "../../shared/sms/SmsService.js";
import { config } from "../../shared/config.js";
import { logger } from "../../shared/logger.js";
import { emitToUser } from "../../shared/chat/gateway.js";
import { runInTenantContext } from "../../shared/tenantContext.js";
import type { PaymentReceivedPayload } from "../../shared/events/types.js";
import * as preferencesService from "../notification-preferences/service.js";
import type { NotificationListQuery } from "./schema.js";

type Ctx = { userId: string; tenantId: string; role: string };

const SELECT = {
  id: true,
  tenantId: true,
  userId: true,
  type: true,
  title: true,
  body: true,
  link: true,
  readAt: true,
  createdAt: true,
} satisfies Prisma.NotificationSelect;

type Row = Prisma.NotificationGetPayload<{ select: typeof SELECT }>;

function toDto(row: Row): NotificationDTO {
  return {
    id: row.id,
    tenantId: row.tenantId,
    userId: row.userId,
    type: row.type as NotificationType,
    title: row.title,
    body: row.body,
    link: row.link,
    readAt: row.readAt ? row.readAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
  };
}

export async function list(
  ctx: Ctx,
  query: NotificationListQuery,
): Promise<NotificationDTO[]> {
  const where: Prisma.NotificationWhereInput = { userId: ctx.userId };
  if (query.unreadOnly) where.readAt = null;
  const rows = await prisma().notification.findMany({
    where,
    orderBy: { createdAt: "desc" },
    take: query.limit,
    select: SELECT,
  });
  return rows.map(toDto);
}

export async function unreadCount(ctx: Ctx): Promise<UnreadCountResult> {
  const count = await prisma().notification.count({
    where: { userId: ctx.userId, readAt: null },
  });
  return { count };
}

/// Mark a single notification read. Idempotent: if the row is already read we
/// re-fetch and return it (200) rather than 404. If the row doesn't exist OR
/// belongs to another user (even within the same tenant), 404 — no existence
/// leak across users.
export async function markRead(
  ctx: Ctx,
  id: string,
): Promise<NotificationDTO> {
  const flipped = await prisma().notification.updateMany({
    where: { id, userId: ctx.userId, readAt: null },
    data: { readAt: new Date() },
  });
  if (flipped.count === 0) {
    // Either already read or not ours / nonexistent. The follow-up findFirst
    // below resolves the ambiguity without a second roundtrip in the common
    // (already-read) case.
  }
  const row = await prisma().notification.findFirst({
    where: { id, userId: ctx.userId },
    select: SELECT,
  });
  if (!row) throw Errors.notFound("Notification not found");
  return toDto(row);
}

export async function markAllRead(ctx: Ctx): Promise<MarkAllReadResult> {
  const result = await prisma().notification.updateMany({
    where: { userId: ctx.userId, readAt: null },
    data: { readAt: new Date() },
  });
  return { marked: result.count };
}

/// Producer — fan out an INVOICE_PAID notification to every OWNER+ADMIN of the
/// tenant. Called inside the payment-recording transaction so a notification
/// failure rolls back the payment (rare; acceptable trade-off — see plan §7).
///
/// `tx` is required because the only caller is itself inside a Prisma
/// transaction; passing it through means the notification rows commit
/// atomically with the payment + invoice-status update.
export async function createInvoicePaid(
  ctx: Ctx,
  invoice: {
    id: string;
    number: string;
    totalCents: bigint;
    currency: string;
    customerSnapshot: unknown;
  },
  tx: ExtendedTx,
): Promise<void> {
  // Tenant lookup is non-scoped (Tenant isn't in TENANT_SCOPED_MODELS); the
  // caller already proved tenancy. We only need users matching this tenantId
  // and OWNER/ADMIN role. Also pull email + name for the email producer.
  const recipients = await tx.user.findMany({
    where: {
      tenantId: ctx.tenantId,
      role: { in: ["OWNER", "ADMIN"] },
    },
    select: { id: true, email: true, name: true },
  });
  if (recipients.length === 0) return;

  // Story 9.5 — bulk-load INVOICE_PAID prefs for every recipient in one
  // round-trip; per-channel filter happens below. Missing row = all enabled
  // (opt-out default).
  const prefs = await preferencesService.getEffectiveBulk(
    recipients.map((r) => r.id),
    "INVOICE_PAID",
    tx,
  );
  const isInAppEnabled = (userId: string) =>
    prefs.get(userId)?.inApp !== false;
  const isEmailEnabled = (userId: string) =>
    prefs.get(userId)?.email !== false;

  const customerName =
    (invoice.customerSnapshot as { name?: string } | null)?.name ?? "customer";
  const totalRupees = (Number(invoice.totalCents) / 100).toLocaleString("en-IN", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  const totalFormatted =
    invoice.currency === "INR" ? `₹${totalRupees}` : `${totalRupees} ${invoice.currency}`;

  // IN_APP — write rows only for recipients who haven't disabled the channel.
  const inAppRecipients = recipients.filter((r) => isInAppEnabled(r.id));
  if (inAppRecipients.length > 0) {
    await tx.notification.createMany({
      data: inAppRecipients.map((r) => ({
        tenantId: ctx.tenantId,
        userId: r.id,
        type: "INVOICE_PAID" as const,
        title: `Invoice ${invoice.number} paid`,
        body: `${totalFormatted} received from ${customerName}`,
        link: `/invoices/${invoice.id}`,
      })),
    });
  }

  // EMAIL — enqueue per recipient who has an email address AND hasn't
  // disabled the channel. Outbox writes use the same `tx` so a producer
  // failure rolls back the payment (same atomicity contract as the in-app
  // fan-out from 9.4).
  const emailRecipients = recipients.filter(
    (r) => r.email && isEmailEnabled(r.id),
  );
  if (emailRecipients.length > 0) {
    const tenant = await tx.tenant.findUnique({
      where: { id: ctx.tenantId },
      select: { name: true },
    });
    const invoiceUrl = `${config.appUrl}/invoices/${invoice.id}`;
    for (const r of emailRecipients) {
      await emailService().enqueue(
        "invoice-paid",
        r.email!,
        {
          recipientName: r.name ?? r.email!,
          invoiceNumber: invoice.number,
          totalFormatted,
          customerName,
          tenantName: tenant?.name ?? "your workspace",
          invoiceUrl,
        },
        { client: tx as never },
      );
    }
  }
}

/**
 * Story 13.1+13.2 — event-bus version of createInvoicePaid. Called by the
 * notification consumer for each `payment.received` event. Differences from
 * the sync version:
 *   - Opens its own Prisma transaction (no caller `tx`).
 *   - Stamps every notification row with `eventId` so broker retries dedupe
 *     via the partial unique index `(event_id, user_id)`.
 *   - Uses email `dedupeKey = "notif:<eventId>:<userId>"` so retries don't
 *     re-enqueue duplicate emails.
 *   - Calls `smsService().enqueue("invoice-paid", ...)` for users whose
 *     `smsEnabled` pref is true AND who have a `phoneNumber`.
 *   - AFTER commit: re-fetches the just-inserted rows by `eventId` and
 *     emits `notification:new` to each recipient's user-room over the
 *     existing chat Socket.IO gateway.
 */
export async function dispatchInvoicePaid(
  payload: PaymentReceivedPayload,
  eventId: string,
): Promise<void> {
  // Run inside a tenant context so `prisma()` (used by getEffectiveBulk
  // and tx.notification.createMany via the extension) auto-scopes to this
  // event's tenant. Synthetic "system" user for the actor — the actor only
  // matters for audit-log writers, which this dispatch path doesn't trigger.
  await runInTenantContext(
    { tenantId: payload.tenantId, userId: "system", role: "OWNER" },
    () => doDispatchInvoicePaid(payload, eventId),
  );
}

async function doDispatchInvoicePaid(
  payload: PaymentReceivedPayload,
  eventId: string,
): Promise<void> {
  const recipients = await rawPrisma().user.findMany({
    where: {
      tenantId: payload.tenantId,
      role: { in: ["OWNER", "ADMIN"] },
    },
    select: {
      id: true,
      email: true,
      name: true,
      phoneNumber: true,
    },
  });
  if (recipients.length === 0) return;

  const prefs = await preferencesService.getEffectiveBulk(
    recipients.map((r) => r.id),
    "INVOICE_PAID",
  );
  const isInAppEnabled = (userId: string) =>
    prefs.get(userId)?.inApp !== false;
  const isEmailEnabled = (userId: string) =>
    prefs.get(userId)?.email !== false;
  const isSmsEnabled = (userId: string) =>
    prefs.get(userId)?.sms !== false;

  const customerName = payload.customerName ?? "customer";
  const totalRupees = (
    Number(BigInt(payload.invoiceTotalCents)) / 100
  ).toLocaleString("en-IN", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  const totalFormatted =
    payload.invoiceCurrency === "INR"
      ? `₹${totalRupees}`
      : `${totalRupees} ${payload.invoiceCurrency}`;

  const inAppRecipients = recipients.filter((r) => isInAppEnabled(r.id));
  const emailRecipients = recipients.filter(
    (r) => r.email && isEmailEnabled(r.id),
  );
  const smsRecipients = recipients.filter(
    (r) => r.phoneNumber && isSmsEnabled(r.id),
  );

  let tenantName = "your workspace";
  if (emailRecipients.length > 0 || smsRecipients.length > 0) {
    const tenant = await rawPrisma().tenant.findUnique({
      where: { id: payload.tenantId },
      select: { name: true },
    });
    if (tenant?.name) tenantName = tenant.name;
  }
  const invoiceUrl = `${config.appUrl}/invoices/${payload.invoiceId}`;

  await rawPrisma().$transaction(async (tx) => {
    if (inAppRecipients.length > 0) {
      // skipDuplicates honors the `(event_id, user_id)` partial unique
      // index — broker retries don't double-insert.
      await tx.notification.createMany({
        data: inAppRecipients.map((r) => ({
          tenantId: payload.tenantId,
          userId: r.id,
          type: "INVOICE_PAID" as const,
          title: `Invoice ${payload.invoiceNumber} paid`,
          body: `${totalFormatted} received from ${customerName}`,
          link: `/invoices/${payload.invoiceId}`,
          eventId,
        })),
        skipDuplicates: true,
      });
    }
    for (const r of emailRecipients) {
      await emailService().enqueue(
        "invoice-paid",
        r.email!,
        {
          recipientName: r.name ?? r.email!,
          invoiceNumber: payload.invoiceNumber,
          totalFormatted,
          customerName,
          tenantName,
          invoiceUrl,
        },
        {
          client: tx as never,
          dedupeKey: `notif:${eventId}:${r.id}`,
        },
      );
    }
  });

  // SMS — outside the tx because SmsService writes to its own SmsOutbox; the
  // existing service is fire-and-forget against rawPrisma. Stub provider
  // logs only at MVP; idempotency is best-effort (a retry may double-send
  // an SMS — acceptable until a real provider is wired with its own dedupe).
  for (const r of smsRecipients) {
    try {
      await smsService().enqueue("invoice-paid", r.phoneNumber!, {
        tenantName,
        invoiceNumber: payload.invoiceNumber,
        totalFormatted,
        customerName,
      });
    } catch (err) {
      logger.warn(
        { err, userId: r.id, eventId },
        "notif: SMS enqueue failed (continuing with other channels)",
      );
    }
  }

  // Post-commit WS push: re-fetch the rows we just wrote (by eventId) so
  // the WS payload is the actual DB DTO. Emitting before commit risks
  // pushing a phantom notification if the tx aborts.
  if (inAppRecipients.length === 0) return;
  const rows = await rawPrisma().notification.findMany({
    where: { eventId },
    select: SELECT,
  });
  for (const row of rows) {
    emitToUser(row.userId, "notification:new", toDto(row));
  }
}
