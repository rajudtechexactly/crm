import type { Prisma } from "@crm/db";
import type {
  MarkAllReadResult,
  Notification as NotificationDTO,
  NotificationType,
  UnreadCountResult,
} from "@crm/shared-types";
import { prisma, type ExtendedTx } from "../../shared/db.js";
import { Errors } from "../../shared/errors.js";
import { emailService } from "../../shared/email/EmailService.js";
import { config } from "../../shared/config.js";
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
