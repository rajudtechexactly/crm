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
