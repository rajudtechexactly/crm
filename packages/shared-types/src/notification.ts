// Story 9.4 — In-App Notification Center.

export type NotificationType = "INVOICE_PAID";

export type Notification = {
  id: string;
  tenantId: string;
  userId: string;
  type: NotificationType;
  title: string;
  body: string | null;
  link: string | null;
  readAt: string | null;
  createdAt: string;
};

export type NotificationListQuery = {
  unreadOnly?: boolean;
  limit?: number;
};

export type UnreadCountResult = { count: number };
export type MarkAllReadResult = { marked: number };

// Story 9.5 — per-user notification preferences.

export type NotificationChannel = "EMAIL" | "SMS" | "IN_APP";

export type NotificationPreferenceCurrent = {
  email: boolean;
  sms: boolean;
  inApp: boolean;
};

export type NotificationPreferenceRow = {
  key: string;
  label: string;
  description: string;
  channels: NotificationChannel[];
  current: NotificationPreferenceCurrent;
};

export type NotificationPreferencesResponse = {
  events: NotificationPreferenceRow[];
};

export type UpdateNotificationPreferenceInput =
  Partial<NotificationPreferenceCurrent>;

// Story 13.1+13.2 — Real-time notification push events. Today the only one
// is `notification:new` (server → user-room when a notification row is
// created by the consumer). Reuses the existing chat Socket.IO gateway —
// one connection per browser tab serves both surfaces.
export const NOTIFICATION_EVENTS = {
  NEW: "notification:new",
} as const;

export type NotificationEventName =
  (typeof NOTIFICATION_EVENTS)[keyof typeof NOTIFICATION_EVENTS];

/** Payload for `notification:new` — the freshly created Notification DTO. */
export type NotificationNewPayload = Notification;
