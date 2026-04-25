// Story 9.5 — canonical registry of notification event types. The FE pulls
// this list (via GET /me/notification-preferences) to render one row per
// event with toggles for each supported channel. Adding a new event:
//   1. Bump `NotificationType` enum in schema.prisma + migration.
//   2. Add an entry below.
//   3. Add a producer somewhere that fires it (and consults
//      notificationPreferencesService.getEffectiveOne before delivering).
//
// `channels` is the truth for "which toggles to show for this event". A
// channel listed here implies a producer exists or is planned. Don't add SMS
// to an event until an SMS producer for it is wired — otherwise the FE shows
// a misleading toggle.

export type NotificationChannel = "EMAIL" | "SMS" | "IN_APP";

export type NotificationEventDefinition = {
  key: "INVOICE_PAID";
  label: string;
  description: string;
  channels: NotificationChannel[];
};

export const NOTIFICATION_EVENTS = [
  {
    key: "INVOICE_PAID",
    label: "Invoice paid",
    description: "When a customer pays one of your invoices in full.",
    // SMS deliberately omitted — no SMS producer for invoice-paid in P1
    // (Story 9.3 shipped the SMS abstraction but no consumer wires this
    // event yet). When that lands, add "SMS" here.
    channels: ["EMAIL", "IN_APP"],
  },
] as const satisfies readonly NotificationEventDefinition[];

export type NotificationEventKey = (typeof NOTIFICATION_EVENTS)[number]["key"];

const KEYS = new Set<string>(NOTIFICATION_EVENTS.map((e) => e.key));

export function isKnownEventKey(key: string): key is NotificationEventKey {
  return KEYS.has(key);
}

export function findEvent(
  key: string,
): NotificationEventDefinition | undefined {
  return NOTIFICATION_EVENTS.find((e) => e.key === key);
}
