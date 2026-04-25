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

**Jira ID:** `9.4` · **Epic:** Notifications (Email + SMS) · **Priority / Points:** `P1 | 5`
**Title:** In-App Notification Center — bell icon in topbar polls unread count every 30s; click marks read
**Description:** Bell icon in UI shows unread notifications (polling every 30s in Phase 2; WS in Phase 3).
**Acceptance Criteria:**
- Given a new notification, When created server-side, Then it appears in the user's bell within 30s.
- Given a user clicks a notification, When opened, Then it is marked as read.

---

## 2. Context Check
- **No notification scaffolding today.** No `notifications` table, no bell, no consumer that emits "something happened in the app" events. This story builds the whole vertical: schema → service → HTTP → React Query hooks → bell UI → wire ONE producer so the bell has something visible to show end-to-end.
- **Schema — one row per (tenant, user, type, link).** Storing a single notification with a `notification_recipients` join would be cleaner for "broadcast to all admins" but adds a join + read-state-per-row complexity that P1 doesn't need. With one row per recipient, fetching "my unread count" is a flat indexed `SELECT count(*) WHERE userId = $1 AND readAt IS NULL` and "mark mine read" is a `UPDATE WHERE id = $1 AND userId = $2`. Fan-out to 5 admins = 5 rows. We pay this cost only when a producer fans out; the read path is the hot path and stays trivial.
- **Polling, not WebSockets.** Story explicitly defers WS to Phase 3. Bell badge polls `GET /notifications/unread-count` every 30s via React Query `refetchInterval`. List inside the dropdown loads on open (not polled while open) — keeps the polling traffic to one tiny query per session.
- **Two endpoints, not one.** `GET /notifications/unread-count` returns `{ count: number }` — cheapest possible query, runs every 30s for every logged-in user. `GET /notifications?unreadOnly=&limit=` returns the list — runs only when the dropdown opens. Splitting them keeps the 30s background poll from pulling row data the user usually doesn't look at.
- **API surface (4 endpoints):**
  1. `GET /notifications?unreadOnly=true|false&limit=20` (`requireTenant`) — list, ordered by `createdAt DESC`. Default `limit=20`, max 50. Tenant-scoped; user-scoped to caller (`userId = ctx.userId`) — never see other users' notifications even within the same tenant.
  2. `GET /notifications/unread-count` (`requireTenant`) — `{ count: number }`. Same scoping.
  3. `POST /notifications/:id/read` (`requireTenant`) — flip `readAt = now()` if currently null; idempotent (re-reading is a no-op, returns 200). 404 if not found OR not owned by caller (treat "owned by another user in same tenant" as not-found to avoid leaking existence).
  4. `POST /notifications/read-all` (`requireTenant`) — `UPDATE notifications SET readAt = now() WHERE userId = $1 AND readAt IS NULL`. Returns `{ marked: <count> }`. UX-critical — without it, a user with 50 stale notifications can't clear the badge.
  - **No public POST /notifications.** Notifications are produced by other modules calling the internal `notifications.create()` service, never by the UI.
- **Producer wired in this story: invoice → PAID transition.** When `paymentsService.recordPayment()` (or the Stripe webhook handler — same code path) flips an invoice to `PAID`, fan out an `INVOICE_PAID` notification to every `OWNER` + `ADMIN` of the tenant (one row per recipient). Title `Invoice <number> paid`, body `<formattedTotal> received from <customerName>`, link `/invoices/<id>`. This is the single producer in scope; future stories can add more (e.g., overdue notifications when the daily sweep flips `OVERDUE`).
- **Why fan out to OWNER + ADMIN, not all members.** The money side of the app is owners-and-admins territory in the existing RBAC model (admin panel, payments, invoice cancel are all OWNER/ADMIN-gated). Sales reps (MEMBER) creating leads don't need to know when their org's payments land; that's accounting's signal. If a tenant wants every member to see payment events, that's a "notification preferences" story (P3).
- **FE shape.** `<NotificationBell />` in the topbar (next to user menu). Renders `<Bell />` icon; if `unreadCount > 0` overlays a small red badge with the count (or `9+` if >9). Click toggles a Radix `<Popover>` containing the list. Each item: 3-line max — title (semibold), one-line body (truncated with `text-ellipsis`), relative time ("2m ago" via `Intl.RelativeTimeFormat` — no `date-fns` dep, the formatter is built in). Unread items have a small dot indicator + slightly darker bg. Click an item → call `useMarkRead` mutation, then if `link` present `navigate(link)`. Footer of dropdown has "Mark all as read" button (only visible if `unreadCount > 0`). Empty state: `<BellOff />` icon + "No notifications yet."
- **Polling cadence — 30s for unread-count only.** `useUnreadCount` uses React Query `refetchInterval: 30_000, refetchIntervalInBackground: false` (don't burn battery on background tabs). The list hook (`useNotifications`) has no `refetchInterval`; React Query refetches on `window focus` by default which covers "I switched tabs and want to see what's new". When the bell opens, list hook fires; when an item is read or "mark all" runs, both hooks invalidate so the badge updates without waiting for the next 30s tick.
- **Idempotency + concurrency.** Two browser tabs both clicking the same notification within ms of each other → second `POST /:id/read` is a harmless no-op (the `UPDATE … WHERE readAt IS NULL` on a now-read row affects 0 rows; we still return 200). Same logic for `read-all` — the `UPDATE` is naturally idempotent. No optimistic locking needed.
- **Tenant + user isolation.** All 4 endpoints filter by both `tenantId` (from `ctx`) AND `userId` (also from `ctx`). Adding `Notification` to `TENANT_SCOPED_MODELS` in `db.ts` handles `tenantId` auto-injection; the `userId` filter we add explicitly in the repo. Tests cover both axes (cross-tenant 404, cross-user 404).
- **Out of scope:** WebSocket push (P3) · per-user notification preferences (P3) · notification categories with filters · "mark as unread" · notification deletion · email-as-notification (separate channel) · notifications for non-payment events (overdue, lead reassignment, etc. — future stories).

## 3. Files to Touch
| Layer | Path |
|---|---|
| DB | `packages/db/prisma/schema.prisma` (+ `Notification` model + `NotificationType` enum) · `packages/db/prisma/migrations/<ts>_add_notifications/migration.sql` |
| API (modify) | `apps/api/src/shared/db.ts` (+ `Notification` in `TENANT_SCOPED_MODELS`) |
| API (new) | `apps/api/src/modules/notifications/{repo,service,controller,routes,schema}.ts` |
| API (modify) | `apps/api/src/app.ts` (mount `/notifications` router) |
| API (modify, producer wiring) | `apps/api/src/modules/payments/service.ts` — when `recordPayment` flips invoice to PAID, call `notificationsService.createInvoicePaid(ctx, invoice)`. Must include the Stripe webhook path too (same service — `webhooks/stripe/handler.ts` already calls into `paymentsService.recordPayment`, so wiring once at the service layer covers both flows). |
| API (modify) | `apps/api/src/modules/users/repo.ts` (or wherever) — add `findOwnersAndAdmins(tenantId)` helper if not already present |
| API tests | `apps/api/src/modules/notifications/notifications-list.test.ts` · `notifications-mark-read.test.ts` · `notifications-unread-count.test.ts` · `notifications-fanout-on-payment.test.ts` |
| FE (new) | `apps/web/src/features/notifications/api/{useNotifications,useUnreadCount,useMarkRead,useMarkAllRead}.ts` |
| FE (new) | `apps/web/src/features/notifications/components/NotificationBell.tsx` |
| FE (new) | `apps/web/src/features/notifications/utils/relativeTime.ts` (Intl.RelativeTimeFormat helper) |
| FE (modify) | `apps/web/src/shared/layout/Topbar.tsx` (or equivalent) — render `<NotificationBell />` |
| FE (modify) | `packages/shared-types/src/index.ts` — add `Notification` + `NotificationType` types |
| Postman | New `EPIC 9` folder entries: list / unread-count / mark read / mark all read |

## 4. Implementation Steps
**DB:**
1. **Schema** —
   ```prisma
   enum NotificationType {
     INVOICE_PAID
     // future: INVOICE_OVERDUE, PAYMENT_RECEIVED, LEAD_ASSIGNED, ...
   }

   model Notification {
     id        String           @id @default(uuid()) @db.Uuid
     tenantId  String           @map("tenant_id") @db.Uuid
     userId    String           @map("user_id") @db.Uuid
     type      NotificationType
     title     String
     body      String?
     link      String?
     readAt    DateTime?        @map("read_at") @db.Timestamptz(6)
     createdAt DateTime         @default(now()) @map("created_at") @db.Timestamptz(6)

     tenant Tenant @relation(fields: [tenantId], references: [id], onDelete: Cascade)
     user   User   @relation(fields: [userId], references: [id], onDelete: Cascade)

     @@index([tenantId, userId, createdAt(sort: Desc)])
     @@index([tenantId, userId, readAt])
     @@map("notifications")
   }
   ```
2. **Migration** `<ts>_add_notifications` — `CREATE TYPE notification_type` + `CREATE TABLE notifications` + both indexes. FK to `tenants(id)` ON DELETE CASCADE; FK to `users(id)` ON DELETE CASCADE (tenant deletion or user deletion takes the user's notifications with it).

**BE:**
1. **`shared/db.ts`** — add `'Notification'` to `TENANT_SCOPED_MODELS` so the Prisma extension auto-injects `tenantId` on all Notification queries.
2. **`modules/notifications/repo.ts`** — Prisma calls only:
   - `list(userId, { unreadOnly, limit })` → `findMany`, ordered `createdAt desc`, where `{ userId, ...(unreadOnly ? { readAt: null } : {}) }`.
   - `unreadCount(userId)` → `count({ where: { userId, readAt: null } })`.
   - `markRead(id, userId)` → `updateMany({ where: { id, userId, readAt: null }, data: { readAt: new Date() } })` — returns the `count` (0 if already read or not owned).
   - `markAllRead(userId)` → `updateMany({ where: { userId, readAt: null }, data: { readAt: new Date() } })`.
   - `findById(id, userId)` → for the post-mark fetch (so controller can return the updated row).
   - `create({ tenantId, userId, type, title, body?, link? }, tx?)` — accepts an optional `tx` so producers can chain into their existing transaction.
3. **`modules/notifications/service.ts`**:
   - `list(ctx, query)` / `unreadCount(ctx)` / `markRead(ctx, id)` / `markAllRead(ctx)` — pass `ctx.userId` through to the repo.
   - `markRead`: if `updateMany` returned `count === 0`, do a follow-up `findById` — if the row exists but is already read, return it (idempotent 200); if it doesn't exist (or belongs to another user), throw 404. This way clicking an already-read notification still renders fine.
   - `createInvoicePaid(ctx, invoice, tx?)` — fan-out helper: load OWNER+ADMIN userIds for the tenant, then `Promise.all(users.map(u => repo.create({ ... }, tx)))`. Each row gets the SAME `(type, title, body, link)`. `link = '/invoices/<id>'`.
4. **`modules/notifications/schema.ts`** — Zod for the list query (`unreadOnly: z.coerce.boolean().optional()`, `limit: z.coerce.number().int().min(1).max(50).default(20)`).
5. **`modules/notifications/controller.ts` + `routes.ts`** — standard 4 endpoints, `requireTenant` on all, `validate(uuidIdParamSchema, "params")` on the `:id` route.
6. **`app.ts`** — `app.use("/notifications", notificationsRouter)`.
7. **Producer wiring** — in `modules/payments/service.ts::recordPayment` (the existing path that handles BOTH manual record AND Stripe webhook ingestion), after the invoice-status update flips to `PAID`, call `await notificationsService.createInvoicePaid(ctx, invoice, tx)` inside the same transaction. The fan-out becomes part of the payment commit — if the notification create fails the payment rolls back (acceptable; the table can't realistically fail after a successful payment INSERT).

**Tests (4 new files, ~12 cases):**
1. **`notifications-list.test.ts`** (3 cases):
   - Returns my notifications ordered desc.
   - `unreadOnly=true` filters to `readAt IS NULL`.
   - Cross-tenant: tenant A user can't see tenant B's notifications even with the same userId in the URL (which they wouldn't have, but the scope is double-checked).
2. **`notifications-mark-read.test.ts`** (4 cases):
   - **AC2 happy path**: POST `/:id/read` → 200, row.readAt is now non-null.
   - Idempotent: marking an already-read notification → 200, readAt unchanged.
   - Cross-tenant id → 404.
   - Same-tenant, different-user id → 404 (don't leak existence).
3. **`notifications-unread-count.test.ts`** (2 cases):
   - Returns correct count for the caller; ignores other users' notifications.
   - Returns 0 when none unread.
4. **`notifications-fanout-on-payment.test.ts`** (3 cases — covers AC1 producer side):
   - Recording a payment that flips invoice to PAID → one notification per OWNER+ADMIN of the tenant. MEMBERs not included.
   - Stripe webhook path (mock the SDK like existing webhook tests do) → same fan-out happens.
   - Recording a partial payment that does NOT flip status → no notification created.

**FE:**
1. **`features/notifications/api/useUnreadCount.ts`** — `useQuery(['notifications','unread-count'], …, { refetchInterval: 30_000, refetchIntervalInBackground: false })`. Returns `{ count: number }`.
2. **`features/notifications/api/useNotifications.ts`** — `useQuery(['notifications','list', { unreadOnly }], …, { enabled: opts.enabled })`. The bell passes `enabled: dropdownOpen` so the list query only fires while the popover is open.
3. **`features/notifications/api/useMarkRead.ts`** + **`useMarkAllRead.ts`** — `useMutation` with `onSuccess` invalidating both `['notifications','list']` and `['notifications','unread-count']`.
4. **`features/notifications/utils/relativeTime.ts`** — small helper using `Intl.RelativeTimeFormat('en', { numeric: 'auto' })`. Returns "2m ago", "1h ago", "yesterday", or absolute date for >7 days. No new dep.
5. **`components/NotificationBell.tsx`**:
   - Renders `<Button variant="ghost" size="icon">` with `<Bell />` icon. Overlays a small red badge `<span>` showing `count > 9 ? '9+' : count` when `count > 0`.
   - Wraps in Radix `<Popover>` (already used elsewhere in the codebase); on open, sets local `dropdownOpen` state which enables `useNotifications`.
   - Dropdown content (~360px wide): header "Notifications", scrollable list (max-h ~480px), footer with `<Button variant="ghost" size="sm" onClick={markAllRead}>Mark all as read</Button>` (only when unread > 0).
   - Each item is a `<button>` with title (semibold, line-clamp-1), body (text-slate-600 line-clamp-1), relative-time on the right. Unread items have `bg-indigo-50` and a small `<span>` dot before the title.
   - Click handler: `await markReadMut.mutateAsync(item.id)`; close popover; `if (item.link) navigate(item.link)`.
   - Empty state: centered `<BellOff />` + "No notifications yet" subhead.
6. **`Topbar.tsx`** — render `<NotificationBell />` to the left of the existing user menu.
7. **`packages/shared-types`** — add `Notification` (and reuse from FE/API).

## 5. Acceptance Verification
| AC | Proof |
|---|---|
| 1 — new notification appears in bell within 30s | Producer side: `notifications-fanout-on-payment.test.ts::record payment → flips PAID → fans out to OWNER+ADMIN`. Polling side: `useUnreadCount` configured with `refetchInterval: 30_000` (assertable by reading the hook source). Manual: log in as OWNER, leave bell visible, in another tab record a payment that fully pays an invoice; bell badge updates within 30s. |
| 2 — clicking marks as read | `notifications-mark-read.test.ts::happy path → readAt set + status 200`. Manual: click an unread item in the bell dropdown, badge count drops by 1 and the row's dot disappears. |

## 6. Definition of Done
**DB:** `notifications` table + enum + 2 indexes via migration · FK CASCADE both ways.
**BE:** 4 endpoints (`list`, `unread-count`, `mark read`, `mark all read`) · `notificationsService.createInvoicePaid` producer wired into `paymentsService.recordPayment` so both manual + Stripe webhook paths fan out · 12 new tests + ACs green · existing 287 still green; total ~299 · ESLint + typecheck clean.
**FE:** `<NotificationBell />` in topbar · 30s polling on unread-count · list loads on open · click → mark read + optional navigate · "Mark all as read" button · empty state · web typecheck clean · sonner toast on mutation errors only (success is silent — the badge dropping is feedback enough).
**Ship:** Postman EPIC 9 + 4 entries · PR linked to Jira `9.4`.

## 7. Notes / Decisions
- **One row per recipient, not a join table.** Simpler reads (the 30s-polled hot path), simpler writes, simpler tests. Pays a small write cost only when a producer fans out (typically 1–3 admins). If we ever cross 100 admins per tenant, revisit; for SMB target market this is fine for years.
- **Polling at 30s, not WS.** The story explicitly defers WS to Phase 3. 30s × N concurrent users is well within the cheap-query budget — `unread-count` is a single indexed `count(*)`. We pay the latency now (up to 30s for the badge to refresh) in exchange for not building WS infrastructure today.
- **Two endpoints (count + list), not one combined.** Splitting them keeps the 30s background poll tiny — most polls return `{ count: 0 }` and don't pull row data the user isn't looking at. Combined endpoint would make every bell-badge tick fetch the full list.
- **`mark read` is idempotent.** Re-clicking an already-read notification is a no-op success, not a 409. The UI doesn't disable read items so this needs to be safe.
- **404 leak avoidance.** Same-tenant-other-user requests get 404, not 403. Same as how other resources hide existence across users in the same tenant.
- **One producer wired in this story (invoice → PAID).** Picked because (a) it's a celebratory event users actually want to see, (b) it covers both manual and webhook paths through one service call, (c) it gives a real demoable smoke path. Other producers (overdue sweep, lead-assigned, etc.) are deliberate follow-ups so this story stays sized.
- **Fan-out to OWNER+ADMIN only.** Matches the existing RBAC partition for money-related events. MEMBERs see payment notifications nowhere else in the UI; adding them here would be inconsistent. Per-user opt-in is a P3 preferences story.
- **No `mark as unread` / no delete.** Out of scope; both add UX surface (icons, confirms) and tests for behavior the story doesn't ask for. Read items just sit at the bottom of the list; users can filter via `unreadOnly` if we add that toggle later.
- **`Intl.RelativeTimeFormat` instead of `date-fns`.** Native, zero dep, "2m ago" / "1h ago" / "yesterday" cover everything we need. If we ever want richer formatting (calendar dates with smart fallback), we add a dep then.
- **Producer transactional with the payment.** The fan-out happens inside the same `tx` as the payment commit. If the notification insert fails (DB up, table missing some column?) the payment rolls back. That's the right tradeoff: notification failure is rare and indicates a deploy problem; we'd rather refuse the payment than silently lose the signal. (Alternative: enqueue notifications via outbox like emails. P1 scope says no — bell is read straight from `notifications`, no worker, no async. If we ever externalize notifications via WS push or mobile push, we add an outbox then.)
