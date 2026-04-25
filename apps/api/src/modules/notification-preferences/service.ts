import type {
  NotificationPreferenceCurrent,
  NotificationPreferenceRow,
  NotificationPreferencesResponse,
  UpdateNotificationPreferenceInput,
} from "@crm/shared-types";
import { prisma, type ExtendedTx } from "../../shared/db.js";
import {
  NOTIFICATION_EVENTS,
  type NotificationEventKey,
} from "../../shared/notifications/events.js";

type Ctx = { userId: string; tenantId: string; role: string };

const DEFAULT_CURRENT: NotificationPreferenceCurrent = {
  email: true,
  sms: true,
  inApp: true,
};

function rowToCurrent(row: {
  emailEnabled: boolean;
  smsEnabled: boolean;
  inAppEnabled: boolean;
}): NotificationPreferenceCurrent {
  return {
    email: row.emailEnabled,
    sms: row.smsEnabled,
    inApp: row.inAppEnabled,
  };
}

/// Materialize per-event current state for the caller. Each registry event
/// gets a row in the response — if the user hasn't toggled anything yet, the
/// `current` block is the all-true default.
export async function getEffective(
  ctx: Ctx,
): Promise<NotificationPreferencesResponse> {
  const rows = await prisma().notificationPreference.findMany({
    where: { userId: ctx.userId },
  });
  const byKey = new Map(rows.map((r) => [r.eventType, r]));
  const events: NotificationPreferenceRow[] = NOTIFICATION_EVENTS.map((e) => {
    const row = byKey.get(e.key);
    return {
      key: e.key,
      label: e.label,
      description: e.description,
      channels: [...e.channels],
      current: row ? rowToCurrent(row) : { ...DEFAULT_CURRENT },
    };
  });
  return { events };
}

/// Bulk-load helper for fan-out producers. Returns a map keyed by userId;
/// any user not present in the map (or with no row) gets the all-true default
/// at the call site via `prefsByUser.get(userId) ?? DEFAULT_CURRENT`.
///
/// Takes an optional `tx` so producers can run inside their existing
/// transaction (the bulk read joins the same unit of work — sensible since
/// the producer's downstream `createMany` / `enqueue` calls do too).
export async function getEffectiveBulk(
  userIds: string[],
  eventType: NotificationEventKey,
  tx?: ExtendedTx,
): Promise<Map<string, NotificationPreferenceCurrent>> {
  if (userIds.length === 0) return new Map();
  const client = (tx ?? prisma()) as unknown as {
    notificationPreference: {
      findMany: (args: {
        where: { userId: { in: string[] }; eventType: NotificationEventKey };
      }) => Promise<
        Array<{
          userId: string;
          emailEnabled: boolean;
          smsEnabled: boolean;
          inAppEnabled: boolean;
        }>
      >;
    };
  };
  const rows = await client.notificationPreference.findMany({
    where: { userId: { in: userIds }, eventType },
  });
  return new Map(rows.map((r) => [r.userId, rowToCurrent(r)]));
}

/// Upsert the row for (caller, eventType). Only the supplied fields are
/// touched; absent fields stay at their current value (or the column default
/// on first create).
export async function upsert(
  ctx: Ctx,
  eventType: NotificationEventKey,
  patch: UpdateNotificationPreferenceInput,
): Promise<NotificationPreferenceRow> {
  const data: Record<string, boolean> = {};
  if (patch.email !== undefined) data.emailEnabled = patch.email;
  if (patch.sms !== undefined) data.smsEnabled = patch.sms;
  if (patch.inApp !== undefined) data.inAppEnabled = patch.inApp;

  const row = await prisma().notificationPreference.upsert({
    where: { userId_eventType: { userId: ctx.userId, eventType } },
    create: {
      tenantId: ctx.tenantId,
      userId: ctx.userId,
      eventType,
      emailEnabled: patch.email ?? true,
      smsEnabled: patch.sms ?? true,
      inAppEnabled: patch.inApp ?? true,
    } as never,
    update: data,
  });

  const def = NOTIFICATION_EVENTS.find((e) => e.key === eventType)!;
  return {
    key: def.key,
    label: def.label,
    description: def.description,
    channels: [...def.channels],
    current: rowToCurrent(row),
  };
}
