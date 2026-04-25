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

**Jira ID:** `9.5` · **Epic:** Notifications (Email + SMS) · **Priority / Points:** `P2 | 3`
**Title:** Notification Preferences per User — toggle email / SMS / in-app per event type; producers consult prefs before delivering
**Description:** User toggles email/SMS/in-app per event type.
**Acceptance Criteria:**
- Given a user disables email for "invoice paid", When the event fires, Then no email is sent (in-app still shown).

---

## 2. Context Check
- **What exists going in.** Story 9.4 shipped the in-app `Notification` table + bell + a single producer: when `paymentsService.recordPayment` flips an invoice to PAID, it fans out `INVOICE_PAID` rows to every OWNER+ADMIN. There is **no email producer for invoice-paid today** and no SMS producer either. The only "channel" actually delivering INVOICE_PAID is in-app.
- **Why the AC needs us to add an email producer.** AC1 says "user disables email for invoice paid → no email is sent". For that gate to mean anything, an invoice-paid email has to exist in the first place. So this story does two things: (a) builds the preferences table + endpoints + producer-side gate, AND (b) wires a NEW `invoice-paid` email template + producer alongside the existing in-app fan-out. Otherwise the AC is vacuous.
- **Schema — one row per (user, eventType), three boolean columns.** `notification_preferences(tenantId, userId, eventType, emailEnabled, smsEnabled, inAppEnabled)`, unique on `(userId, eventType)`. Considered: a fully normalized `(userId, eventType, channel, enabled)` shape, or a JSONB blob on `users`. The 3-boolean shape wins because (a) UI maps directly to the columns, (b) the producer's hot-path lookup is one row, (c) adding new event types just inserts new rows, no schema change. A bitfield was considered and rejected — three named columns are cheaper to read in SQL and the savings don't matter at our cardinality.
- **Default behavior — opt-out, not opt-in.** If no preference row exists for `(userId, eventType)`, treat all three channels as `enabled = true`. This matches the existing behavior (post-9.4 every OWNER+ADMIN gets an in-app row on every paid invoice) — adding the preference layer must not silently mute anyone. The only way to disable a channel is for the user to flip a toggle, which writes the row.
- **Allow muting all channels.** No "must keep one channel on" guard. If a user explicitly silences every channel for an event, that's their call.
- **Event registry — `apps/api/src/shared/notifications/events.ts`.** A typed list with metadata each event supports:
  ```ts
  export const NOTIFICATION_EVENTS = [
    {
      key: "INVOICE_PAID",
      label: "Invoice paid",
      description: "When a customer pays one of your invoices in full.",
      channels: ["EMAIL", "IN_APP"], // SMS deliberately omitted — no SMS producer for invoice-paid in P1
    },
  ] as const;
  ```
  - The FE renders one toggle per (event, supported channel). Channels not in the registry list don't show a toggle for that event — preferences for unsupported channels stay irrelevant.
  - Adding a new event type is two changes: bump the `NotificationType` enum + add an entry here. The preferences table accommodates without migration.
- **API surface (2 endpoints, both `/me`-scoped):**
  1. `GET /me/notification-preferences` (`requireTenant`) — returns `{ events: [{ key, label, description, channels: [...], current: { email, sms, inApp } }] }`. Materializes per-event current state from the registry + the (possibly missing) DB row. Defaults to `{ email: true, sms: true, inApp: true }` for any event the user hasn't toggled.
  2. `PATCH /me/notification-preferences/:eventType` (`requireTenant`) — body `{ email?: bool, sms?: bool, inApp?: bool }`. Upserts the row; only the fields supplied are touched. Validates `eventType` against the registry (404 unknown). Returns the row.
  - Why not `PUT /me/notification-preferences` (full state)? PATCH-per-event maps 1:1 to the UI (each toggle is independent), keeps payloads tiny, and avoids race conditions where two tabs each PUT a stale full state.
- **Producer-side gate — single helper, two channels.**
  - In `notifications/service.ts::createInvoicePaid` (already exists), bulk-load all recipients' preferences for `INVOICE_PAID` in one query, then filter:
    - In-app row written iff `inAppEnabled !== false` (default true).
    - Email enqueued iff `emailEnabled !== false` AND `user.email` is present.
  - SMS gate is wired in code but no SMS producer exists for INVOICE_PAID, so the `smsEnabled` column has no current effect. Documented in §7.
- **New email template `invoice-paid`.** Subject `Invoice <number> paid — <totalFormatted>`, body greets the user by name (recipient is the OWNER/ADMIN, not the customer), explains who paid, links back to the invoice. Same `escape()` helper, same shell as `invoice-sent`. One snapshot test added to `templates.test.ts`.
- **Transactional with the payment.** The bulk-pref-load + in-app `createMany` + email `enqueue` calls all run inside the existing payment `tx` (we already pass `tx` to `createInvoicePaid` from 9.4; `emailService().enqueue(..., { client: tx })` extends the same tx to the email outbox row). A pref-load failure rolls back the payment — preserves the 9.4 contract that the producer is atomic with the business write.
- **Tenant + user isolation.** `NotificationPreference` joins `TENANT_SCOPED_MODELS`, so the `tenantId` auto-injection guarantees no cross-tenant lookup. The `:eventType` PATCH is scoped to `ctx.userId` from the JWT — a user can only edit their own preferences.
- **FE shape — `Settings → Notifications` page.** New route `/settings/notifications`. Table with one row per registry event:
  - Left column: event label + description.
  - Right columns: one `<Switch>` per supported channel (Email / In-app currently). Toggle fires `useUpdatePreference` mutation immediately (no Save button — auto-save matches modern apps).
  - Sonner success toast on update; error toast on failure with revert.
  - Empty state isn't possible (registry is static + non-empty); skeleton on first load.
- **Out of scope:** scheduling preferences ("don't notify me on weekends") · per-tenant defaults that override per-user · digest mode (one daily summary instead of per-event) · push channel · the SMS gate having any effect today (no SMS producer for invoice-paid) · adding new producers for events other than INVOICE_PAID.

## 3. Files to Touch
| Layer | Path |
|---|---|
| DB | `packages/db/prisma/schema.prisma` (+ `NotificationPreference` model) · `packages/db/prisma/migrations/<ts>_add_notification_preferences/migration.sql` |
| API (new) | `apps/api/src/shared/notifications/events.ts` (event registry) |
| API (new) | `apps/api/src/modules/notification-preferences/{service,controller,routes,schema}.ts` |
| API (modify) | `apps/api/src/shared/db.ts` (+ `NotificationPreference` in `TENANT_SCOPED_MODELS`) |
| API (modify) | `apps/api/src/app.ts` (mount `/me/notification-preferences` router) |
| API (modify) | `apps/api/src/shared/email/templates.ts` (+ `invoice-paid` template) |
| API (modify) | `apps/api/src/modules/notifications/service.ts::createInvoicePaid` — bulk-load prefs, gate IN_APP fan-out + enqueue email producer (per-recipient gated) |
| API tests | `apps/api/src/modules/notification-preferences/preferences-get.test.ts` · `preferences-update.test.ts` · `apps/api/src/modules/notifications/notifications-respect-preferences.test.ts` (the AC test) · `apps/api/src/shared/email/templates.test.ts` (new snapshot for `invoice-paid`) |
| FE (new) | `apps/web/src/features/settings/notifications/api/{useNotificationPreferences,useUpdatePreference}.ts` |
| FE (new) | `apps/web/src/features/settings/notifications/components/NotificationPreferencesPage.tsx` |
| FE (new) | `apps/web/src/shared/ui/Switch.tsx` (small Tailwind toggle — only if no existing primitive) |
| FE (modify) | settings router + sidebar — add link to the new page |
| FE (modify) | `packages/shared-types/src/notification.ts` — add `NotificationChannel`, `NotificationPreferenceRow`, `NotificationPreferencesResponse` |
| Postman | EPIC 9: `Get notification preferences (9.5)` + `Update notification preference (9.5)` |

## 4. Implementation Steps
**DB:**
1. **Schema** —
   ```prisma
   model NotificationPreference {
     id             String           @id @default(uuid()) @db.Uuid
     tenantId       String           @map("tenant_id") @db.Uuid
     userId         String           @map("user_id") @db.Uuid
     eventType      NotificationType @map("event_type")
     emailEnabled   Boolean          @default(true) @map("email_enabled")
     smsEnabled     Boolean          @default(true) @map("sms_enabled")
     inAppEnabled   Boolean          @default(true) @map("in_app_enabled")
     createdAt      DateTime         @default(now()) @map("created_at") @db.Timestamptz(6)
     updatedAt      DateTime         @updatedAt @map("updated_at") @db.Timestamptz(6)

     tenant Tenant @relation(fields: [tenantId], references: [id], onDelete: Cascade)
     user   User   @relation(fields: [userId], references: [id], onDelete: Cascade)

     @@unique([userId, eventType])
     @@map("notification_preferences")
   }
   ```
2. **Migration** `<ts>_add_notification_preferences` — `CREATE TABLE notification_preferences` + unique index on `(user_id, event_type)` + FKs to `tenants` and `users` ON DELETE CASCADE.

**BE:**
1. **`shared/db.ts`** — add `'NotificationPreference'` to `TENANT_SCOPED_MODELS` for tenantId auto-injection.
2. **`shared/notifications/events.ts`** — typed registry as shown in §2. Exports `NOTIFICATION_EVENTS` (frozen array) + helper `findEvent(key) → entry | undefined`.
3. **`shared/email/templates.ts`** — add `invoice-paid` template:
   - Payload `{ recipientName: string; invoiceNumber: string; totalFormatted: string; customerName: string; tenantName: string; invoiceUrl: string }`.
   - Subject: `Invoice ${invoiceNumber} paid — ${totalFormatted}`.
   - Body: greets the recipient (the OWNER/ADMIN, not the customer), explains who paid and how much, links back to the invoice. Same `escape()` helper, mirrors `invoice-sent` shell.
   - Snapshot test added to `templates.test.ts`.
4. **`modules/notification-preferences/schema.ts`** — Zod for PATCH body (`{ email: z.boolean().optional(), sms: z.boolean().optional(), inApp: z.boolean().optional() }`) and `eventTypeParamSchema` validating against `NOTIFICATION_EVENTS` keys.
5. **`modules/notification-preferences/service.ts`**:
   - `getEffective(ctx)` → for each registry entry, find-or-default the row and return `{ key, label, description, channels, current: { email, sms, inApp } }[]`.
   - `getEffectiveOne(userId, eventType, tx?)` → returns `{ email, sms, inApp }` defaulting to `{ true, true, true }` if no row. Used by producers.
   - `getEffectiveBulk(userIds, eventType, tx?)` → returns `Map<userId, { email, sms, inApp }>` — bulk-load helper for fan-out producers; defaults absent rows to all-true.
   - `upsert(ctx, eventType, patch)` → `prisma.notificationPreference.upsert({ where: { userId_eventType: { ... } }, create: { ...patch with defaults true }, update: patch })`. Returns the row.
6. **`modules/notification-preferences/controller.ts` + `routes.ts`** — `GET /` and `PATCH /:eventType`. Mounted at `/me/notification-preferences` so the URL self-documents the user-scope.
7. **`app.ts`** — `app.use('/me/notification-preferences', notificationPreferencesRouter)`.
8. **Producer wiring — `modules/notifications/service.ts::createInvoicePaid`**:
   - Bulk-load prefs for all OWNER+ADMIN recipients in one query: `getEffectiveBulk(recipientIds, 'INVOICE_PAID', tx)`.
   - Filter recipients into `inAppRecipients` (`prefs.inApp` true) and `emailRecipients` (`prefs.email` true AND `user.email` truthy).
   - Existing `createMany` for `inAppRecipients` (no change in shape).
   - NEW: for each `emailRecipients` user, `await emailService().enqueue('invoice-paid', user.email, payload, { client: tx })`. Loop is fine — N is typically 1-3.
   - User query needs to also select `email` and `name` (currently only selects `id`).

**Tests (4 new files, ~10 cases):**
1. **`preferences-get.test.ts`** (2 cases):
   - With no prefs row → returns each registry event with `current: { email: true, sms: true, inApp: true }`.
   - With a row that disabled email → that event's `current.email === false`; others still default true.
2. **`preferences-update.test.ts`** (3 cases):
   - PATCH with `{ email: false }` → row created with `email: false, sms: true, inApp: true`. Re-PATCH with `{ inApp: false }` → row updated to `{ email: false, sms: true, inApp: false }` (partial, doesn't reset email).
   - Unknown event type → 404.
   - Cross-user: user can only modify their own prefs (validated via JWT `sub`).
3. **`notifications-respect-preferences.test.ts`** (3 cases — the AC test):
   - **AC1**: User with `email: false` for INVOICE_PAID — pay an invoice → no `invoice-paid` outbox row for that user; in-app row STILL created.
   - User with `inApp: false` and `email: true` — no in-app row for that user; `invoice-paid` outbox row IS created.
   - User with no prefs row (default) — both in-app row AND email outbox row created.
4. **`templates.test.ts`** (1 added case) — inline snapshot for `invoice-paid` (subject + html + text) with HTML-special chars in `tenantName`.

**FE:**
1. **`shared-types`** — add:
   ```ts
   export type NotificationChannel = "EMAIL" | "SMS" | "IN_APP";
   export type NotificationPreferenceCurrent = { email: boolean; sms: boolean; inApp: boolean };
   export type NotificationPreferenceRow = {
     key: string; label: string; description: string;
     channels: NotificationChannel[]; current: NotificationPreferenceCurrent;
   };
   export type NotificationPreferencesResponse = { events: NotificationPreferenceRow[] };
   export type UpdateNotificationPreferenceInput = Partial<NotificationPreferenceCurrent>;
   ```
2. **`features/settings/notifications/api/useNotificationPreferences.ts`** — `useQuery(['notification-preferences'], …)`.
3. **`features/settings/notifications/api/useUpdatePreference.ts`** — `useMutation` PATCHing `/me/notification-preferences/:eventType`. `onSuccess` invalidates the prefs list.
4. **`features/settings/notifications/components/NotificationPreferencesPage.tsx`** — table with one row per registry event:
   - Left: `<div>` event label (semibold) + description (text-slate-500).
   - Right: one toggle per supported channel (`EMAIL` → "Email" label, `IN_APP` → "In-app", `SMS` → "SMS" — only shown if the event lists it).
   - `<Switch>` toggle calls `mutateAsync({ eventType: row.key, [channelLower]: !current })` immediately. Sonner success toast; on error, revert the local view via React Query refetch + error toast.
   - First-load skeleton (`<div class="h-12 animate-pulse">` × event count).
5. **Settings router/sidebar** — add a `Notifications` entry to the existing settings nav (next to Profile / Branding / etc.).
6. **`shared/ui/Switch.tsx`** — small Tailwind switch primitive if none exists. Otherwise reuse.

## 5. Acceptance Verification
| AC | Proof |
|---|---|
| 1 — disable email for invoice-paid → no email sent (in-app still shown) | `notifications-respect-preferences.test.ts::user with email:false → no invoice-paid outbox row, in-app row created`. Manual: in Settings → Notifications, flip "Email" off for "Invoice paid"; record a payment that fully pays an invoice; check Mailtrap (no new email) AND check the bell (badge incremented + new in-app row visible). |

## 6. Definition of Done
**DB:** `notification_preferences` table + unique index on `(user_id, event_type)` + FK CASCADE both ways.
**BE:** 2 `/me/notification-preferences` endpoints · event registry `NOTIFICATION_EVENTS` exported · `invoice-paid` email template added · `createInvoicePaid` producer bulk-loads prefs and gates BOTH the IN_APP fan-out and the new email enqueue per-recipient · 10 new tests + AC green · existing 299 still green; total ~309 · ESLint + typecheck clean.
**FE:** `Settings → Notifications` page renders one row per registry event, one toggle per supported channel · auto-save on toggle (no Save button) · sonner toast on success/error · `Notifications` link added to settings nav · web typecheck clean.
**Ship:** Postman EPIC 9 + 2 new entries · PR linked to Jira `9.5`.

## 7. Notes / Decisions
- **Why this story has to add an email producer.** AC1 phrases the gate around "no email is sent", but pre-9.5 there was no invoice-paid email producer at all (only in-app). Shipping the gate without the producer would make AC1 vacuously pass. So this story does double duty: build the preferences layer AND wire the first email producer that consumes it. Keeps the AC honest end-to-end.
- **One row per `(user, eventType)`, not per `(user, eventType, channel)`.** Three named boolean columns (`emailEnabled`, `smsEnabled`, `inAppEnabled`) maps directly to the UI, gives one-row hot-path lookups, and adding a new event type is just a new row insert (no schema change). The fully normalized "(user, eventType, channel, enabled)" shape would 3x the row count and require GROUP BY for the bulk lookup. We optimize for the read path the producer hits on every send.
- **Default = all channels enabled when no row exists.** Maintains the post-9.4 contract that every OWNER+ADMIN gets in-app on every paid invoice. The opposite (default off) would silently mute every existing user the moment this story ships. Users explicitly opt out; never opt in.
- **Allow muting all channels.** No "must keep one channel on" guard. If a user wants total silence on an event, that's their call.
- **Per-event registry in code, not DB.** `NOTIFICATION_EVENTS` is a frozen TS array — adding an event is a code change (also requires a `NotificationType` enum bump). Keeping it in code means: (a) the FE/BE share the canonical list via shared-types or HTTP, (b) labels and descriptions are version-controlled with the producer that fires the event, (c) no separate "event types" admin screen needed for P2.
- **PATCH per event, not PUT full state.** Each toggle is independent; PATCH-per-event keeps payloads tiny and avoids two-tab races where a stale full state overwrites concurrent edits.
- **Producer-side gate, not delivery-time gate.** We could check prefs inside `EmailWorker` or `EmailTransport.send()` instead of at enqueue. Producer-side wins because (a) skipped channels never even hit the outbox, saving DB writes + worker cycles, (b) the audit trail is cleaner (no `email_outbox` rows in `SENT` or `FAILED` for muted users), (c) the gate runs in the same transaction as the business write. The trade-off: if a user toggles their pref AFTER the row is enqueued but BEFORE it's delivered, we still send. Acceptable — the window is at most a few seconds and the user clearly hadn't opted out before the event happened.
- **Bulk pref-load, not per-recipient.** The fan-out queries OWNER+ADMIN once and then loads their prefs in one round-trip, not N. Saves N-1 DB queries when there are 5+ admins.
- **SMS column has no current effect.** No SMS producer for `INVOICE_PAID` exists today (the SMS abstraction is in place from Story 9.3 but nothing wires it for invoice-paid). The `smsEnabled` column is in the schema for future use; the registry deliberately omits SMS from `INVOICE_PAID.channels` so the FE doesn't show a misleading toggle. When an SMS producer for invoice-paid lands, we'll add `SMS` to that registry entry and the existing pref column lights up.
- **`PATCH /me/...` instead of `/users/me/...`.** Matches the existing `/me/*` pattern (e.g. `/auth/me`). Also makes RBAC trivially obvious — no `:userId` to second-guess.
- **No "reset to defaults" endpoint in this story.** A user wanting all defaults can set every channel back to `true`; that's two clicks per event. If the registry grows past ~10 events we revisit. Adding `DELETE /me/notification-preferences/:eventType` (which would remove the row, reverting to default) is cheap when needed.
