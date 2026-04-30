# plan.md — Per-Story Implementation Plan

> Sections 0/A/B are constants. Paste story in §1, then fill §2–7. One story per branch.

## 0. Requirements
Multi-tenant B2B SaaS — CRM + GST Invoicing for Indian freelancers/SMBs. Responsive SPA + REST API.
**Must:** Auth (verify/reset/invite) · RBAC (`OWNER/ADMIN/MEMBER`) · Multi-tenancy (`tenant_id` everywhere) · CRM (Leads/Contacts/Deals) · Invoice (GST, sequential #, PDF, send) · Payments (manual + Razorpay) · Notifications (email/SMS/in-app; WS P3+) · Chat (P3+) · Admin panel · Analytics.
**Non-functional:** zero cross-tenant leakage · p95 <500ms · standard envelope + global error handler · Zod everywhere · structured logs (`requestId/tenantId/userId`) · all side-effects via service interface (swap to events in P3) · INR/IST/GSTIN defaults.

## A. Architecture
**Now (P1): Modular Monolith.** Express modules: `auth, tenants, leads, contacts, invoices, payments, admin`. One Postgres, shared schema. React (Vite) SPA. Sync email/SMS. One Docker container.
**Path:** P1 monolith → P2 +Razorpay/Redis → P3 Hybrid (RabbitMQ workers + Socket.IO) → P4 Microservices (Auth → Billing → Notif/Chat) behind API gateway.
**Rules:** modules talk via service interfaces only (no cross-module joins); each module owns its tables; tenant scoping enforced in `BaseTenantRepo`, not controllers.
**Layout:** `apps/api/modules/*`, `apps/api/shared/*`, `apps/web/src/features/*`, `packages/db`, `packages/shared-types`.
**Stack:** Node+Express · Postgres · React/Vite · Zod · Pino · Docker · (P3+ RabbitMQ, Socket.IO, Redis).

## B. Frontend Design
**Stack:** React 18 + TS · React Router v6 · React Query + Zustand · React Hook Form + Zod · Tailwind + shadcn/ui (Radix) · lucide-react · Recharts (P3) · socket.io-client (P3).
**Layout:** sidebar + topbar + content; mobile drawer + bottom tabs; **auth pages use `AuthLayout` split-screen (gradient brand panel left lg+, form right — never plain centered form on white);** `/admin/*` separate shell (red accent).
**System:** Inter + JetBrains Mono · 4px grid · indigo primary + semantic colors · shadcn baseline components · labels-on-top forms · server-paginated tables · skeleton loads · toasts (success 3s / error 6s).
**UX:** optimistic for low-risk mutations, pessimistic for money moves · typed-confirm for destructive actions · route-level error boundaries · keyboard-complete forms · WCAG AA contrast · visible focus rings.
**Polish (modern-CRM bar — HubSpot / Linear / Pipedrive class):** dense data-first layouts · generous white space + 14px base type · subtle shadows (no heavy gradients) · 150ms transitions on hover/focus · eyebrow → headline → subhead type hierarchy on every page · **sonner toaster for every async action** (success/error/info — never `alert`; field-level → `setError`, non-field → `toast`) · leading-icon inputs on auth forms · illustrated empty states with primary CTA · inline edit where safe · skeleton > spinner for loads >150ms · hover-lift on clickable cards · avatar chips · stage-colored pipeline pills · breadcrumbs on detail pages · command palette (Cmd/Ctrl-K) P2+ · shortcuts `/`,`g l`,`n` — never wireframe-y; over-design slightly before shipping plain.
**API client:** one axios instance in `shared/api/client.ts` — attach token, auto-refresh on 401, unwrap envelope, throw typed error; hooks keyed `['<feature>','list'|'detail',params]`.

---

## 1. Story (paste here)

**Jira ID:** `13.1 + 13.2` · **Epic:** Event-Driven Notifications (Phase 3) · **Priority / Points:** `P0 | 13`
**Title:** Notification Worker + Real-Time WS Push
**Description:** A single notification consumer subscribes to all relevant domain events and fans out to email, SMS, in-app, and WebSocket channels per user preferences. The bell icon polling from Phase 2 is replaced with WS push (with polling fallback when WS is unavailable). Worker and push are one feature: the worker dispatches the WS event.
**Acceptance Criteria:**
- AC1 — Given a `PaymentReceived` event, When consumed, Then email + in-app + WS notification are dispatched per user prefs.
- AC2 — Given a notification is created, When the user is connected, Then the bell updates in <1s via WS.
- AC3 — Given the WS is down, When the fallback is active, Then polling resumes every 30s.

---

## 2. Context Check

### 2.1 What exists going in.
- **Notification table + NotificationPreference** (Story 9.4 + 9.5) — schema is already correct: `(tenantId, userId, type, title, body, link, readAt)` + per-user opt-out per channel (`emailEnabled`, `smsEnabled`, `inAppEnabled`).
- **Today's producer is sync, not event-driven.** `payments/service.ts` calls `notificationsService.createInvoicePaid(...)` **inside the payment Prisma transaction**. The function (a) inserts in-app rows for OWNER+ADMIN, (b) bulk-loads prefs, (c) enqueues `invoice-paid` emails through the existing `event_outbox` (Story 11.4 — emails are already async). It runs inline — payment latency includes notification fan-out.
- **Event bus is wired** (Story 11.1+11.2+11.3 + 11.4). Topology: `crm.events` topic exchange + `crm.events.retry` retry exchange (TTL=30s) + per-consumer DLQ. `EventConsumer` class handles ack / retry / DLQ. Today there are two registered consumers: `audit-events` (subscribes to `invoice.*`) and `email-sender` (subscribes to `email.send`). Routing keys constants live in `shared/events/types.ts`.
- **Email is already published via `event_outbox`** — the email consumer dispatches; we keep using `emailService().enqueue(...)` and don't touch that surface.
- **Chat gateway** (Story 12.x) — Socket.IO server with per-user rooms (`user:${userId}`) joined on connect via the same JWT used for HTTP. Already has helper `emitToUser(userId, event, payload)`. No notifications wiring on this gateway yet.
- **FE bell** (`features/notifications/`) — `useUnreadCount()` polls `/notifications/unread-count` every 30s; `useNotifications({ enabled: open })` fetches the list when the popover is opened. `NotificationBell.tsx` invalidates queries on mark-read mutations.
- **No SMS service yet.** The description names SMS as a channel; today there's no SmsService and no SMS provider configured. Ship a stub interface + log-only impl so the consumer's plumbing is ready, real provider integration is its own follow-up story.

### 2.2 Why move from sync to event-driven for notifications.
- **Latency.** Payment txn currently waits on bulk pref load + `createMany` of N notification rows + N `event_outbox` writes for emails. With even a 20-user tenant that's already ~80ms in the hot path. Eventual consistency via the bus moves it off the request.
- **Resilience.** A bug in pref-loading or notification-creation today rolls back the payment. After this story, a payment-recording failure stays narrow; notification dispatch retries via the broker (3 attempts, 30s TTL between, then DLQ).
- **Multiple consumers.** The same `payment.received` event will eventually feed analytics, audit log, BI export, etc. The notification consumer is just one subscriber — the others bind to the same event without having to thread through the payment service.
- **Trade-off named explicitly.** Notification rows now appear ~100–500ms after the payment commits (broker hop + outbox poll + consumer handler). For a bell badge this is invisible. For an "instant confirmation" UX (e.g., "Payment recorded — also notifying owner") we'd need the request response to wait, which is fine because the **payment endpoint's own response** is independent of notification fan-out.

### 2.3 Routing key + payload.
- **New constant:** `ROUTING_KEYS.PAYMENT_RECEIVED = "payment.received"`.
- **Payload:**
  ```ts
  export interface PaymentReceivedPayload {
    tenantId: string;
    paymentId: string;
    invoiceId: string;
    invoiceNumber: string;
    invoiceTotalCents: string;     // BigInt → string for JSON
    invoiceCurrency: string;
    customerName: string | null;
    paidAt: string;                // ISO8601
  }
  ```
  Why include invoice fields directly: the consumer doesn't need a DB roundtrip to render the notification body. `BigInt → string` is the same convention used in `EmailSendPayload` (JSON can't carry BigInt).
- **Why not reuse `invoice.sent`?** Different lifecycle event. `invoice.sent` fires when the invoice goes out the door; `payment.received` fires when money arrives. Today only the latter triggers notifications, but separate events keep the door open for "invoice sent → notify customer that it's on the way" without a refactor.

### 2.4 Notification consumer design.
- **One consumer, name `notification-fanout`.** Subscribes to `payment.received`. Future events that should produce notifications (`invoice.overdue`, `lead.assigned`, etc.) bind to the same queue under different routing-key patterns.
- **Per-event handler dispatcher** — the consumer's main `handle(envelope)` switches on `routingKey` to a per-event function. Today only `payment.received` is implemented; adding a new event = new handler + new routing-key binding.
- **Per-handler logic for `payment.received`:**
  1. Look up OWNER+ADMIN of `tenantId` (same as today's `createInvoicePaid`).
  2. Bulk-load `NotificationPreference` for `INVOICE_PAID` event type.
  3. **Single Prisma transaction:**
     - `tx.notification.createMany(...)` for in-app-enabled recipients.
     - For each email-enabled recipient: `emailService().enqueue("invoice-paid", ..., { client: tx })` — same pattern Story 11.4 already uses.
     - For each SMS-enabled recipient with a phone number: `smsService().enqueue(...)` — stub-only implementation logs the call (real provider is a follow-up).
  4. **AFTER the transaction commits**, fetch the just-created notification rows (one query — `IN (id1, id2, …)`) and emit `notification:new` to each recipient's `user:${userId}` room via the chat gateway's `emitToUser`. Why fetch after commit: we want to send the WS event with the actual `Notification` DTO, and emitting before commit risks a phantom row if the txn aborts.
- **Idempotency.** EventConsumer retries with the same envelope on failure. To avoid creating duplicate in-app rows on retry, we add a unique `(eventId, userId)` index on `Notification` and write `eventId` into a new column `event_id` that's null for legacy/sync producers and populated by the consumer. On retry, `createMany({ skipDuplicates: true })` quietly skips already-inserted rows. The `eventId` is the envelope's `id` (already minted by `EventPublisher`).
- **Email enqueue idempotency.** `event_outbox` rows are inserted by template+to+payload — re-enqueueing the same event twice on retry creates two outbox rows = two emails. To dedupe, we add an optional `dedupe_key` column on `event_outbox` (`(dedupe_key)` unique, NULL allowed) and the email-enqueue helper uses `tenantId:eventId:recipientUserId` as the key. Existing email senders (auth verify, password reset, invoice send) don't pass a key; they keep working as today.

### 2.5 WS push design.
- **Reuse the chat gateway** as the realtime gateway. The gateway is already authenticated and joins each socket to `user:${userId}` on connect. Adding a notification event means: emit `notification:new` (payload = Notification DTO) on the user-room.
- **No new socket connection.** One Socket.IO connection per browser tab serves both chat and notifications. Aesthetic: rename the gateway file to `realtime/gateway.ts` later if/when more surfaces use it; not in this story.
- **New shared-types constant:** `NOTIFICATION_EVENTS.NEW = "notification:new"`. Payload is the existing `Notification` DTO from `@crm/shared-types`.
- **FE subscribe.** A new module-level subscriber in `features/notifications/socket/notificationsSubscriber.ts` (matches the `useCall.ts` pattern) listens for `notification:new` and:
  1. `queryClient.invalidateQueries({ queryKey: ["notifications", "unread-count"] })`
  2. `queryClient.invalidateQueries({ queryKey: ["notifications", "list"] })`
  3. **Optional toast:** `toast(notification.title, { description: notification.body })` — only when the bell popover is closed (so the user gets *some* visible signal even if their cursor isn't on the badge). Skip the toast if bell is already open.
- **Why invalidate vs. push DTO directly into the cache.** Invalidating triggers a refetch which (a) keeps the source-of-truth in the DB, (b) avoids "the WS event missed and the cache is now stale" footguns, (c) one network roundtrip on a cheap endpoint is fine. Direct cache-write is a future optimization if the bell becomes a perf hotspot.

### 2.6 Polling fallback for the bell (AC3).
- **Today:** `useUnreadCount` polls every 30s unconditionally (when foregrounded).
- **After:** read the existing chat-socket status (`useChatSocket(s => s.status)`). When `status === "connected"`, set `refetchInterval: false` (no polling — WS push handles it). Anything else (`connecting`, `error`, `idle`), `refetchInterval: 30_000`. The badge stays correct in both modes.
- **No flap protection.** When the WS reconnects after a brief disconnect, polling pauses immediately; the most-recent fetch within the last 30s is good enough. For longer outages, the next interval lands at most 30s after disconnect.
- **Same toggle for the list** (`useNotifications`) — but it only refetches when the popover is open, so polling pause is mostly cosmetic there.

### 2.7 Migration of the existing sync producer.
- **`payments/service.ts`**: replace the inline `await notificationsService.createInvoicePaid(...)` call with `await paymentPublisher().paymentReceived({...}, { client: tx })`. The payment txn now writes one event_outbox row instead of N notification rows + N email rows.
- **`notifications/service.ts::createInvoicePaid`**: stays exported but is no longer called from `payments/service.ts`. The notification consumer's handler IS the new producer; we keep the old function around as a thin wrapper around the same logic so its existing tests still pass against the same code path. Concretely: the consumer's per-event handler IS `createInvoicePaid` (renamed `dispatchInvoicePaid` to make the new role obvious), and it's reused with the WS-emit step appended.
- **No double-fire risk.** The sync call is removed in the same PR that adds the consumer. There's no code path that produces both at once.

### 2.8 SMS — minimal stub now, full integration later.
- **New `SmsService` interface** with one method `enqueue({ to, template, payload })` that, for the MVP, logs at info level: `"[sms] would-send to=… template=… payload=…"`.
- **NotificationPreference.smsEnabled** is already the right gate. The consumer only calls `smsService().enqueue(...)` for users who have it true AND have a `phoneNumber` (we add a nullable `phone_number` column on `User` in this story — small surface, unblocks future Twilio/MSG91 work without another migration).
- **No real provider this story** — Twilio / MSG91 / Plivo integration is its own multi-environment-vars + signed-webhook + delivery-status story. Out.

### 2.9 Out of scope.
- **Full SMS provider integration** — stub only.
- **Per-event preference UI** — `/settings/notifications` already exists from Story 9.5; no UI changes needed for this story.
- **Notification grouping / digest** — "5 invoices paid in the last hour → one bell entry" is a polish story.
- **Read-state sync across tabs via WS** — when one tab marks a notification read, other tabs find out on next refetch. Adding a `notification:read` event is an easy follow-up but not in AC.
- **Push notifications (browser Notification API / service worker)** — out. Bell + WS only.
- **Renaming the chat gateway to realtime gateway** — cosmetic; defer.
- **Backfilling `event_id` on legacy notifications** — old rows keep `event_id = NULL`; new consumer-produced rows fill it.
- **Other event types (`invoice.overdue`, `lead.assigned`, etc.)** — only `payment.received` this story; the consumer is structured so adding more is a per-handler addition.

## 3. Files to Touch
| Layer | Path |
|---|---|
| DB | `packages/db/prisma/schema.prisma` (+ `Notification.eventId` nullable + unique `(eventId, userId)`; + `User.phoneNumber String?`; + optional `EventOutbox.dedupeKey String?` unique) · `packages/db/prisma/migrations/<ts>_notification_events/migration.sql` |
| Shared types | `packages/shared-types/src/notifications.ts` (+ `NOTIFICATION_EVENTS = { NEW: "notification:new" }`; re-export the `Notification` DTO type as the WS payload) · `packages/shared-types/src/auth.ts` (+ `phoneNumber: string \| null` on `CurrentUser` if exposed; verify) |
| API (new) | `apps/api/src/shared/events/publishers/PaymentPublisher.ts` (typed `paymentReceived(...)` shim) · `apps/api/src/modules/notifications/event-consumer.ts` (`notification-fanout` consumer subscribed to `payment.received`; future events bind here) · `apps/api/src/shared/sms/SmsService.ts` (interface + log-only `LoggingSmsService` + module-level singleton like `EmailService`) |
| API (modify) | `apps/api/src/shared/events/types.ts` (+ `ROUTING_KEYS.PAYMENT_RECEIVED`; + `PaymentReceivedPayload`) · `apps/api/src/modules/payments/service.ts` (replace inline `createInvoicePaid` call with `paymentPublisher().paymentReceived(...)` inside the same tx) · `apps/api/src/modules/notifications/service.ts` (rename `createInvoicePaid` → `dispatchInvoicePaid` and add the post-commit WS emit step; keep an `eventId` parameter so retries dedupe) · `apps/api/src/shared/email/EmailService.ts` (`enqueue` accepts optional `dedupeKey`, passed through to outbox row) · `apps/api/src/shared/events/EventOutboxPoller.ts` (skip rows whose `dedupe_key` matches an already-published event — handled at the unique index level) · `apps/api/src/server.ts` (register the new consumer alongside `audit-events` + `email-sender`) |
| API tests | `apps/api/src/modules/notifications/notification-fanout-consumer.test.ts` (NEW — 4 cases: payment.received → in-app rows + email outbox + WS emit; opt-out skips channels; retry idempotent (no duplicate rows); SMS-enabled with phone → stub called) · `apps/api/src/modules/notifications/notifications-fanout-on-payment.test.ts` (UPDATE — assert event publish on payment record + consumer fan-out integration) · `apps/api/src/shared/chat/gateway-notifications.test.ts` (NEW — 1 case: `emitToUser('user:X', 'notification:new', ...)` reaches X's connected socket) |
| FE (new) | `apps/web/src/features/notifications/socket/notificationsSubscriber.ts` (module-level chat-socket subscriber; `notification:new` → invalidate `unread-count` + `list`; toast when bell closed) |
| FE (modify) | `apps/web/src/features/notifications/api/useUnreadCount.ts` (refetchInterval reads chat-socket status — `false` when connected, `30_000` otherwise) · `apps/web/src/features/notifications/api/useNotifications.ts` (same toggle) · `apps/web/src/app/RequireAuth.tsx` (side-effect import the new subscriber) |
| FE tests | none (the subscriber is a thin glue; covered by manual + e2e) |
| Postman | Notifications collection — note in the WS Events doc on `notification:new` event |
| Docs | `user_manual.html` — extend the "In-app bell" section to mention real-time updates (no longer 30s lag) and the polling fallback |

## 4. Implementation Steps

### 4.1 DB
1. **Schema** — add `Notification.eventId String? @map("event_id")` + `@@unique([eventId, userId], name: "notif_event_user_uq")` (partial — Prisma represents NULLs as not-equal so legacy rows stay valid; add a partial unique index in the migration manually if needed: `CREATE UNIQUE INDEX ... WHERE event_id IS NOT NULL`). Add `User.phoneNumber String?` + `EventOutbox.dedupeKey String? @unique`.
2. **Migration** `<ts>_notification_events` — three `ALTER TABLE` (add columns) + two index creates. Backwards-compatible (all nullable; no defaults required).

### 4.2 BE — types + publisher
1. **`shared/events/types.ts`**: add `ROUTING_KEYS.PAYMENT_RECEIVED` + `PaymentReceivedPayload`.
2. **`shared/events/publishers/PaymentPublisher.ts`**: typed shim, mirror of `InvoicePublisher`.

### 4.3 BE — payment service migration
1. **`payments/service.ts`**: inside the existing tx (where `createInvoicePaid` is called today), replace with `await paymentPublisher().paymentReceived({...}, { client: tx })`. Pass the same shape (`tenantId`, `paymentId`, `invoiceId`, `invoiceNumber`, `invoiceTotalCents` (string), `invoiceCurrency`, `customerName`, `paidAt`).
2. The outbox poller picks it up; the new consumer dispatches.

### 4.4 BE — SMS stub
1. **`shared/sms/SmsService.ts`**: interface + `LoggingSmsService` (info-log only) + module-level `smsService()` singleton.
2. Wire registration in `server.ts` alongside `emailService` boot.

### 4.5 BE — notification consumer
1. **`modules/notifications/event-consumer.ts`**: new file.
2. Define an `EventConsumer<PaymentReceivedPayload>` named `notification-fanout` bound to `payment.received`.
3. Handler:
   ```ts
   async function handle(envelope: EventEnvelope<PaymentReceivedPayload>) {
     await dispatchInvoicePaid(envelope.payload, envelope.eventId);
   }
   ```
4. **`modules/notifications/service.ts::dispatchInvoicePaid`** — refactor of `createInvoicePaid`:
   - Load recipients (OWNER+ADMIN of tenant).
   - Bulk-load `INVOICE_PAID` prefs.
   - Open Prisma transaction `prisma().$transaction(async (tx) => { ... })`.
   - In-app: `tx.notification.createMany({ data: [...], skipDuplicates: true })` (each row has `eventId` populated → unique index dedupes retries).
   - Email: per email-enabled recipient call `emailService().enqueue("invoice-paid", to, payload, { client: tx, dedupeKey: \`notif:${eventId}:${recipientUserId}\` })`.
   - SMS: per sms-enabled recipient with phone, call `smsService().enqueue(...)` (logs only).
   - End tx.
   - Re-fetch the freshly inserted notification rows by `eventId`.
   - For each row, `emitToUser(userId, "notification:new", row)` — WS push.
5. **`shared/email/EmailService.ts`**: extend `enqueue(...)` signature with optional `dedupeKey`. Pass it through to the `event_outbox.create({ data: { ..., dedupeKey } })` call. The DB unique index ensures a duplicate insert is silently skipped (handle the unique-violation error → treat as success).

### 4.6 BE — gateway + FE invalidation glue
1. **`shared/chat/gateway.ts`**: no behavior change. The existing `emitToUser` is the surface used by the consumer.
2. **FE `notifications/socket/notificationsSubscriber.ts`**:
   ```ts
   import { useChatSocket } from "@/features/chat/socket/useChatSocket";
   import { queryClient } from "@/app/providers";
   import { toast } from "sonner";
   import type { Notification } from "@crm/shared-types";
   import { useNotificationBellStore } from "../components/NotificationBell"; // tiny zustand for "is popover open"

   useChatSocket.subscribe((s) => {
     if (s.status !== "connected") return;
     const off = s.on<Notification>("notification:new", (n) => {
       queryClient.invalidateQueries({ queryKey: ["notifications", "unread-count"] });
       queryClient.invalidateQueries({ queryKey: ["notifications", "list"] });
       if (!useNotificationBellStore.getState().open) {
         toast(n.title, { description: n.body ?? undefined });
       }
     });
     // (cleanup is handled by useChatSocket on disconnect)
   });
   ```
3. **`useUnreadCount.ts`**:
   ```ts
   const status = useChatSocket((s) => s.status);
   return useQuery({
     queryKey: ["notifications", "unread-count"],
     queryFn: fetchUnreadCount,
     refetchInterval: status === "connected" ? false : 30_000,
     refetchIntervalInBackground: false,
   });
   ```
4. **`useNotifications.ts`**: same pattern.
5. **`RequireAuth.tsx`**: `import "@/features/notifications/socket/notificationsSubscriber";`.

### 4.7 BE tests
1. **`notification-fanout-consumer.test.ts`** — direct unit test against the consumer's handler. Stubs `emitToUser` (test double) and asserts it was called for each in-app recipient with the expected payload. Covers AC1.
2. **`notifications-fanout-on-payment.test.ts`** — extend existing test: record a payment → assert one `event_outbox` row with routing key `payment.received` → run the consumer handler → assert in-app rows + email outbox rows.
3. **`gateway-notifications.test.ts`** — minimal: spin up a real gateway, connect a socket as user X, call `emitToUser(X, "notification:new", { id: "n1", ... })` → client receives within 200ms. Covers AC2.
4. **Polling-fallback test** is FE-only and easier to verify by hand; skip the JSDOM MediaStream-style ceremony.

### 4.8 Manual verification of AC3
1. Open the SPA with the API + RabbitMQ running. Confirm the bell badge updates within 1s when a payment is recorded in another tab (AC2 path).
2. Stop the API. The chat-socket flips to `error`. Wait 30s — the bell should poll once and surface any pending unread (after the API is back). Confirm via DevTools network tab.
3. Restart the API. Within seconds the socket reconnects (`status: 'connected'`) → polling pauses (no further `/unread-count` requests). Confirm via DevTools.

## 5. Acceptance Verification
| AC | Proof |
|---|---|
| 1 — `PaymentReceived` → email + in-app + WS per prefs | `notification-fanout-consumer.test.ts → "AC1: email + in-app rows + WS emit"`. Disable `inAppEnabled` for one recipient → no row for that user. Disable `emailEnabled` → no email outbox row. Manual: record a payment → 2nd-tab logged-in user sees toast + bell badge bumps. |
| 2 — Bell updates <1s via WS | `gateway-notifications.test.ts → "emitToUser reaches connected socket within 200ms"`. Manual: record payment in tab A; tab B's bell badge bumps within ~500ms. |
| 3 — Polling resumes every 30s when WS down | Manual per §4.8. Verified by inspecting `useUnreadCount`'s `refetchInterval` reactively reading `useChatSocket((s) => s.status)`. |

## 6. Definition of Done
**DB:** `notification_events` migration with `event_id` + unique partial index, `phone_number`, optional `event_outbox.dedupe_key` unique.
**BE:** `payment.received` routing key + payload type + typed publisher · `notification-fanout` consumer registered alongside existing consumers · `payments/service.ts` publishes via outbox instead of calling `createInvoicePaid` inline · `dispatchInvoicePaid` honors prefs + dedupe + idempotent retry · `LoggingSmsService` stub installed · `emitToUser('notification:new')` after-commit · ESLint + typecheck clean · 6 new tests + existing notification + payment tests still green.
**FE:** module-level `notification:new` subscriber invalidates queries + shows a toast when bell is closed · `useUnreadCount` + `useNotifications` toggle polling based on chat-socket status · web typecheck clean.
**Ship:** `user_manual.html` updated · Postman doc note on `notification:new` WS event · PR linked to Jira `13.1+13.2` with the migration trade-offs (sync→event, atomicity, retry-dedupe) named explicitly.

## 7. Notes / Decisions
- **Sync → event-driven for notifications.** Atomicity moves from "payment + notification rows commit together" to "payment + outbox event row commit together; consumer creates notifications within ~100–500ms". For a bell badge this is invisible; for the payment endpoint this is a latency win.
- **One consumer (`notification-fanout`) for every notification-emitting event.** Avoids the "lots of small consumers" sprawl; routing-key patterns route to per-event handlers inside one process. Easy to split later if any single handler grows hot.
- **Idempotency via `(eventId, userId)` unique on `Notification` + `dedupeKey` unique on `EventOutbox`.** Survives the broker's "at-least-once" semantics. Retries replay safely.
- **WS reuses chat gateway** — same JWT, same per-user rooms. One Socket.IO connection per tab serves both. Renaming the gateway file to `realtime/` is cosmetic and out of scope.
- **Toast on `notification:new` only when the bell popover is closed.** Otherwise the user is already looking at the list — toast would be noise.
- **Polling fallback is reactive on chat-socket status, not a separate ping.** Cheaper than another timer; correct because the bell already trusts the chat-socket auth handshake.
- **SMS is a stub.** Real provider (Twilio for international / MSG91 for India) is a multi-env-vars + signed-webhook + delivery-status follow-up. The pref column + service interface land now so wiring it later is a one-file change.
- **`phone_number` on User is nullable.** Existing users have NULL; SMS-enabled prefs without a phone are a no-op (logged warn). Profile UI to set the phone is out of scope (future polish).
- **No "notification:read" WS event.** Cross-tab read sync waits for the next refetch (typically <30s with WS connected, since invalidation triggers refetch). Adding read-sync is a 1-day follow-up if user feedback says it matters.
- **No "renumber/migrate legacy NotificationType" enum changes.** `INVOICE_PAID` stays as-is; the `payment.received` event maps to `INVOICE_PAID` notifications. Decoupling the wire-protocol event name from the DB enum lets future consumers map the same event to multiple notification types.
- **No backfill of `event_id` on existing notifications.** Old rows keep `event_id = NULL`. Unique index uses `WHERE event_id IS NOT NULL` so legacy rows don't conflict.
- **Outbox poll cadence stays as-is** (Story 11.1 default). Notification latency budget is dominated by the consumer's DB work, not the poll.
- **No new env vars.** RabbitMQ + DB + Cloudinary + JWT_SECRET cover everything this story needs.
- **Audit-log integration unchanged.** The audit-events consumer subscribes to `invoice.*` and continues working independently. `payment.received` doesn't currently feed audit; if it should, that's a one-line binding addition in `audit-events`'s consumer config — out of scope here.
- **Failure isolation between channels.** If the email outbox INSERT fails for one recipient, the whole tx aborts and the consumer retries the entire event. After 3 failures the message goes to DLQ and the admin gets a row in `/admin/dlq`. Per-channel isolation (in-app row commits even if email fails) is more complex and not justified at MVP scale.
- **WS emit happens AFTER the tx commits.** Emitting from inside the tx risks pushing a notification that never lands in the DB if the tx aborts. The post-commit fetch by `eventId` is the cleanest pattern — adds one short query, eliminates the phantom-event class of bug.
