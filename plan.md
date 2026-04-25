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

**Jira ID:** `10.1` · **Epic:** System Refinements (Phase 2) · **Priority / Points:** `P1 | 5`
**Title:** Audit Log for Sensitive Actions — generic `audit_log` capturing who-did-what for invoices + payments, with diff and an admin-only listing UI
**Description:** Log who did what (user, action, entity, before/after) for invoices, payments, role changes.
**Acceptance Criteria:**
- Given an invoice is updated, When saved, Then an audit row is inserted with diff.
- Given an admin views the audit log, When filtered by user, Then matching entries are shown.

---

## 2. Context Check
- **What exists going in.** A narrow per-invoice audit table `invoice_audit_log` exists from Story 4.x — but it ONLY fires on the "edit after SENT" path with a single action `EDITED_AFTER_SENT`. It's not a generic who-did-what log: payments aren't audited, neither are status transitions like CANCELLED, neither are role changes. This story adds a separate generic `audit_log` table covering invoices broadly + payments, with the existing narrow log left alone for back-compat (its tests + code path keep working unchanged).
- **Why a separate `audit_log`, not extending `invoice_audit_log`.** Folding the narrow table into the new generic one is a real refactor that touches `invoice-edit-sent-audit.test.ts`, `invoice-crud.test.ts`, and the SENT-edit code path. That's a different story. Pragmatic call: ship the broad `audit_log` alongside the narrow one. The new FE audit page reads from the generic table only; the narrow table stays internal.
- **Schema — one unified table, not per-entity tables.** `audit_log(tenantId, actorUserId?, actorRole?, action, entityType, entityId, diff?, metadata?, createdAt)`. Considered: separate `payment_audit_log` + `user_audit_log` for stronger types. Unified wins because (a) the AC2 listing must let admins query "everything user X did across all entity types" — a UNION of three tables would be ugly, (b) future entities (deals, contacts) can plug in by just bumping the enum, (c) JSONB `diff` already loses static types, so per-entity tables don't recover much.
- **`actorUserId` is nullable** — Stripe webhook payments have no human actor. The `metadata` JSON captures `{ source: 'stripe-webhook', externalId: ... }` so the listing UI can render "Stripe (webhook)" as the actor when null.
- **`actorRole` snapshotted at write time** — captured from `ctx.role`. Role can change later; we want the audit row to show what role the actor held when they took the action. Same pattern as the rest of the audit-log industry.
- **Diff captures changed fields only.** `diff: Json?` is `{ fieldName: { from, to } }` for UPDATE actions, `null` for CREATE/DELETED/SENT/CANCELLED/RECORDED. We don't store full `before`+`after` snapshots — they balloon row size and are rarely needed (the diff is what auditors look at). If a future compliance ask needs full snapshots we add columns then.
  - **BigInt cents are stringified** before going into the JSONB diff (Postgres JSON doesn't support BigInt). Helper handles this.
  - **Auditable invoice fields:** `status`, `dueDate`, `customerSnapshot`, `currency`, `notes`, `subtotalCents`, `taxCents`, `totalCents`, `lines` (count + summary). Skip `updatedAt` (always changes) and DB-managed fields.
- **Action set:**
  - `UPDATED` — invoice PATCH (covers AC1).
  - `SENT` — invoice SENT.
  - `CANCELLED` — invoice CANCELLED.
  - `DELETED` — invoice DELETE (DRAFT only).
  - `RECORDED` — payment created (manual or webhook).
  - `ROLE_CHANGED` — schema-only. **DEFERRED** — no role-change endpoint exists today; the `PATCH /users/me` endpoint is profile-only. The action is included in the enum so the producer is a one-liner when the endpoint lands. Documented in §7.
- **Entity set:** `INVOICE`, `PAYMENT`, `USER`. (USER is reserved for `ROLE_CHANGED`; no producers in this story.)
- **No CREATED audit for invoices.** Invoice creation is high-volume (every draft) and the row itself is the audit (it has `createdAt` + `createdByUserId`). Adding a generic audit row for every CREATE doubles writes for no auditor signal beyond what's already on the row. Document in §7 — easy to add later if compliance asks.
- **Producer-side wiring — inside the existing transactions.** Audit writes happen in the same Prisma `tx` as the business write so a producer failure rolls back the change. Same atomicity contract as Story 9.4's notification fan-out. Specifically:
  - `invoices/service.ts::update` — diff old vs new on the editable field set, write `UPDATED` row.
  - `invoices/service.ts::send` — write `SENT` row, diff null.
  - `invoices/service.ts::cancel` — write `CANCELLED` row, diff null.
  - `invoices/service.ts::remove` — write `DELETED` row before the delete (FK cascade kicks in afterward), diff null.
  - `payments/service.ts::recordPayment` — write `RECORDED` row, `actorUserId` null when `recordedByUserId` is null (Stripe webhook), `metadata: { externalProvider, externalId }`.
- **HTTP API (2 endpoints, both ADMIN+ only):**
  1. `GET /audit-log?actorUserId=&entityType=&entityId=&page=&limit=` (`requireTenant` + `requireRole('ADMIN')`) — paginated list, ordered `createdAt DESC`. Filters all optional. Returns the standard `paged({ rows, total }, { page, limit })` envelope. Each row hydrates `actor: { id, name, email } | null` so the UI doesn't need a follow-up users fetch.
  2. `GET /audit-log/users` (`requireTenant` + `requireRole('ADMIN')`) — small helper returning `{ id, name, email }[]` of users in the tenant who appear as audit actors (for the filter dropdown). Beats fetching the full user list when only some users have audit entries.
- **RBAC — ADMIN+ only.** Audit data is sensitive (shows everyone's activity, including OWNER actions). MEMBER and below get 403. OWNER + ADMIN both allowed since both already see the full money side.
- **FE shape — `Settings → Audit log` tab (ADMIN+ only).** New route `/settings/audit-log`. Table:
  - Columns: timestamp · actor (name + role badge, "Stripe webhook" when null) · action (color-coded chip) · entity (link to invoice if available) · "View diff" button (only for UPDATED rows that have a non-null diff).
  - Filter row above the table: actor dropdown (populated from `/audit-log/users`), entity-type dropdown (INVOICE / PAYMENT / all), reset link.
  - Server-side pagination via existing `Pagination` primitive (default 25/page, max 100).
  - Sidebar / `SettingsTabs` entry rendered conditionally — MEMBERs don't see the tab.
- **`SettingsTabs` updated.** The 9.5 `SettingsTabs` component gets a third entry "Audit log" — gated on `useCurrentRole() in ['ADMIN', 'OWNER']` so MEMBERs don't see the tab even if they navigate to /settings/tenant.
- **Tenant isolation.** `AuditLog` joins `TENANT_SCOPED_MODELS` — auto-injected `tenantId` keeps tenant A from seeing tenant B's rows even if an admin guesses an `entityId`.
- **Diff helper — pure utility, no Prisma.** `apps/api/src/shared/audit/diff.ts` exports `computeDiff(before, after, fields)` returning `Record<string, { from, to }>` with deep-equality on each field. Handles BigInt by stringifying. Pure-function unit-tested separately from any DB.
- **Out of scope:** role-change producer (no endpoint to wire it into) · audit for deals / contacts / leads · CSV export · audit retention / archival cron · webhook-fired audits to external SIEMs (Splunk, Datadog) · "view full row before/after" — only field diff is stored · audit for the existing narrow `invoice_audit_log` events (those rows still get written too — small redundancy in scope of one entity).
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
| DB | `packages/db/prisma/schema.prisma` (+ `AuditLog` model + `AuditAction` + `AuditEntity` enums) · `packages/db/prisma/migrations/<ts>_add_audit_log/migration.sql` |
| API (new) | `apps/api/src/shared/audit/diff.ts` (pure `computeDiff` utility + BigInt stringify) |
| API (new) | `apps/api/src/modules/audit/{service,controller,routes,schema}.ts` |
| API (modify) | `apps/api/src/shared/db.ts` (+ `AuditLog` in `TENANT_SCOPED_MODELS`) |
| API (modify) | `apps/api/src/app.ts` (mount `/audit-log` router) |
| API (modify, producer wiring) | `apps/api/src/modules/invoices/service.ts` — `update`, `send`, `cancel`, `remove` each write an audit row inside the existing tx |
| API (modify, producer wiring) | `apps/api/src/modules/payments/service.ts::recordPayment` — write `RECORDED` audit row inside the existing tx (covers manual + Stripe webhook paths through the single funnel) |
| API tests | `apps/api/src/shared/audit/diff.test.ts` (unit) · `apps/api/src/modules/audit/audit-log-on-invoice-update.test.ts` (AC1) · `audit-log-list.test.ts` (AC2 — filter by user) · `audit-log-rbac.test.ts` (MEMBER → 403) · `audit-log-on-payment.test.ts` (manual + webhook actors) · `apps/api/src/test/setup.ts` (truncate `audit_log`) |
| FE (new) | `apps/web/src/features/settings/audit-log/api/{useAuditLog,useAuditActors}.ts` |
| FE (new) | `apps/web/src/features/settings/audit-log/components/AuditLogPage.tsx` (table + filters + diff modal) |
| FE (new) | `apps/web/src/features/settings/audit-log/components/AuditDiffModal.tsx` |
| FE (modify) | `apps/web/src/features/settings/components/SettingsTabs.tsx` — add "Audit log" entry, conditionally rendered for ADMIN+ |
| FE (modify) | `apps/web/src/app/router.tsx` — add `/settings/audit-log` route |
| FE (modify) | `packages/shared-types/src/audit.ts` (new) — `AuditLogEntry`, `AuditAction`, `AuditEntity`, `AuditListQuery`, `AuditActor` types |
| Postman | EPIC 10 — `List audit log (10.1)` + `List audit-log actors (10.1)` |

## 4. Implementation Steps
**DB:**
1. **Schema** —
   ```prisma
   enum AuditAction {
     UPDATED
     SENT
     CANCELLED
     DELETED
     RECORDED
     ROLE_CHANGED  // schema-only, no producer in this story
   }

   enum AuditEntity {
     INVOICE
     PAYMENT
     USER
   }

   model AuditLog {
     id          String      @id @default(uuid()) @db.Uuid
     tenantId    String      @map("tenant_id") @db.Uuid
     actorUserId String?     @map("actor_user_id") @db.Uuid
     actorRole   Role?       @map("actor_role")
     action      AuditAction
     entityType  AuditEntity @map("entity_type")
     entityId    String      @map("entity_id") @db.Uuid
     diff        Json?
     metadata    Json?
     createdAt   DateTime    @default(now()) @map("created_at") @db.Timestamptz(6)

     tenant Tenant @relation(fields: [tenantId], references: [id], onDelete: Cascade)
     actor  User?  @relation("auditActor", fields: [actorUserId], references: [id], onDelete: SetNull)

     @@index([tenantId, createdAt(sort: Desc)])
     @@index([tenantId, actorUserId, createdAt(sort: Desc)])
     @@index([tenantId, entityType, entityId, createdAt(sort: Desc)])
     @@map("audit_log")
   }
   ```
   - Tenant relation already cascades on tenant delete. Actor uses `onDelete: SetNull` so audit history survives a user being removed from the tenant.
2. **Migration** `<ts>_add_audit_log` — `CREATE TYPE` for both enums + `CREATE TABLE` + 3 indexes + FKs.

**BE:**
1. **`shared/db.ts`** — add `'AuditLog'` to `TENANT_SCOPED_MODELS`.
2. **`shared/audit/diff.ts`** — pure helper:
   ```ts
   export type Diff = Record<string, { from: unknown; to: unknown }>;
   export function computeDiff(before: Record<string, unknown>, after: Record<string, unknown>, fields: readonly string[]): Diff;
   function jsonSafe(v: unknown): unknown; // BigInt → string, Date → ISO, recurses
   ```
   Unit-tested in isolation; no Prisma involvement.
3. **`modules/audit/service.ts`**:
   - `record(ctx, args, tx)` — small writer: `tx.auditLog.create({ data: { tenantId: ctx.tenantId, actorUserId, actorRole, action, entityType, entityId, diff, metadata } })`. Accepts an optional `actorUserId` override to allow `null` for Stripe webhooks. Always called with a `tx` from the producer's existing transaction.
   - `list(ctx, query)` — paginated `findMany` with optional WHERE filters on `actorUserId`, `entityType`, `entityId`. Includes `actor: { select: { id, name, email } }`. Returns `{ rows, total }`.
   - `actors(ctx)` — `findMany` with `distinct: ['actorUserId']` and join to user, returning `{ id, name, email }[]`.
4. **`modules/audit/schema.ts`** — Zod for the list query (all filters optional, `page`/`limit` standard).
5. **`modules/audit/controller.ts` + `routes.ts`** — 2 endpoints, both `requireTenant` + `requireRole('ADMIN')`. Mounted at `/audit-log`.
6. **`app.ts`** — `app.use('/audit-log', auditRouter)`.
7. **Producer wiring — invoices:**
   - `service.ts::update` — at the top of the tx, snapshot `before = { status, dueDate, customerSnapshot, currency, notes, subtotalCents, taxCents, totalCents }`. After the update completes, compute `diff = computeDiff(before, after, AUDITABLE_INVOICE_FIELDS)`. If `Object.keys(diff).length > 0`, write `auditService.record(ctx, { action: 'UPDATED', entityType: 'INVOICE', entityId: id, diff }, tx)`.
   - `service.ts::send` — write `SENT` row inside the existing `tx`.
   - `service.ts::cancel` — write `CANCELLED` row inside `tx`.
   - `service.ts::remove` — wrap the existing delete in a tx; write `DELETED` row first, then delete (FK cascade handles children).
8. **Producer wiring — payments:**
   - `service.ts::recordPayment` — inside the existing tx (right after the invoice-update + notifications fan-out), write `RECORDED` row. `actorUserId = input.recordedByUserId` (may be `null` for Stripe webhook). `metadata: { externalProvider: input.externalProvider, externalId: input.externalId }`.
9. **`test/setup.ts`** — add `db.auditLog.deleteMany()` to the truncation list (BEFORE the user/tenant deletes since auditLog FKs to user with SetNull, but truncating first keeps things clean).

**Tests (5 new files, ~12 cases):**
1. **`shared/audit/diff.test.ts`** (3 unit cases):
   - Empty `before`/`after` matching → empty diff.
   - One field changed → diff contains only that field with `{ from, to }`.
   - BigInt + Date in payload → serialized as string + ISO; deep-equality holds.
2. **`audit-log-on-invoice-update.test.ts`** (AC1 — 2 cases):
   - PATCH `/invoices/:id` changing `notes` and `dueDate` → exactly one `audit_log` row with `action='UPDATED'`, `entityType='INVOICE'`, `actorUserId=ctx.userId`, `actorRole='OWNER'`, `diff` contains both fields and only those.
   - PATCH that doesn't change anything (no-op edit) → no audit row written.
3. **`audit-log-on-payment.test.ts`** (2 cases):
   - Manual payment via `POST /invoices/:id/payments` → audit row with `action='RECORDED'`, `actorUserId=ctx.userId`, `actorRole='OWNER'`.
   - Stripe webhook payment → audit row with `actorUserId=null`, `actorRole=null`, `metadata.externalProvider='stripe'`, `metadata.externalId` set.
4. **`audit-log-list.test.ts`** (AC2 — 3 cases):
   - List with no filter returns all rows for the tenant, `createdAt DESC`.
   - List with `?actorUserId=<id>` returns only that actor's entries.
   - Pagination: 30 rows, `?page=2&limit=10` returns 10 rows starting at offset 10.
5. **`audit-log-rbac.test.ts`** (2 cases):
   - MEMBER → `GET /audit-log` returns 403.
   - Cross-tenant: tenant A admin can't see tenant B's audit rows (returns empty list, not 404 since the LIST endpoint always returns the empty set when no matches in the caller's tenant).

**FE:**
1. **`shared-types/src/audit.ts`** — `AuditAction`, `AuditEntity`, `AuditActor`, `AuditLogEntry`, `AuditListQuery`, `AuditUsersResponse`. Re-exported from `index.ts`.
2. **`features/settings/audit-log/api/useAuditLog.ts`** — `useQuery(['audit-log', filters], …)` calling `GET /audit-log`. Returns `{ rows, meta }` (paged envelope).
3. **`features/settings/audit-log/api/useAuditActors.ts`** — `useQuery(['audit-log','actors'], …)` calling `GET /audit-log/users`. Cached longer (`staleTime: 60_000`) since the actor list rarely changes mid-session.
4. **`features/settings/audit-log/components/AuditLogPage.tsx`**:
   - `useBranding('Audit log')`. Heading "Audit log" + helper text. `<SettingsTabs />` at top.
   - Filter bar: actor dropdown (`<select>` populated from `useAuditActors`), entity-type dropdown (INVOICE / PAYMENT / All), `Reset` button.
   - Table — columns described in §2. Action chip color: UPDATED slate, SENT indigo, RECORDED emerald, CANCELLED amber, DELETED rose.
   - Pagination using existing `Pagination` primitive.
   - Empty state: "No audit entries yet" + helper text.
   - First-load skeleton.
5. **`features/settings/audit-log/components/AuditDiffModal.tsx`** — opens when "View diff" clicked. For each diff key, renders two columns "From" / "To" with the JSON-serialized values (pre-formatted block). Closes on click outside / Escape.
6. **`SettingsTabs.tsx` (modify)** — read role via `useCurrentRole()`, append `{ to: '/settings/audit-log', label: 'Audit log' }` only when role is `OWNER` or `ADMIN`.
7. **`router.tsx`** — add `/settings/audit-log` route inside the AppShell branch.

## 5. Acceptance Verification
| AC | Proof |
|---|---|
| 1 — invoice updated → audit row inserted with diff | `audit-log-on-invoice-update.test.ts::PATCH changes notes + dueDate → audit_log row with action=UPDATED and diff containing both fields`. Manual: edit a SENT invoice's `notes` field, then open Settings → Audit log → see the new row at the top → click "View diff" → confirm From/To values. |
| 2 — admin filters audit log by user → matching entries shown | `audit-log-list.test.ts::filter by actorUserId returns only that actor's entries`. Manual: as ADMIN, open Settings → Audit log → select a specific user from the actor dropdown → table refetches and shows only their actions. |

## 6. Definition of Done
**DB:** `audit_log` table + 2 enums + 3 indexes + FK CASCADE/SetNull as defined.
**BE:** 2 `/audit-log` endpoints (ADMIN+) · diff helper unit-tested · invoice update/send/cancel/delete + payment record producers all write audit rows inside their existing transactions · 12 new tests + ACs green · existing 308 still green; total ~320 · ESLint + typecheck clean.
**FE:** `Settings → Audit log` page (ADMIN+ only — tab hidden for MEMBERs) · filter by actor + entity type · pagination · diff modal · web typecheck clean.
**Ship:** Postman EPIC 10 + 2 new entries · PR linked to Jira `10.1`.

## 7. Notes / Decisions
- **Generic table over per-entity tables.** AC2's "filter by user" naturally reads from a single table; per-entity tables would force a UNION across three sources for that one query. JSONB diff already loses static types so per-entity gain is small. One unified `audit_log` keeps the FE list flat and the BE producer call uniform.
- **Existing `invoice_audit_log` left alone.** Folding it into the generic table is a real refactor (existing tests + the SENT-edit code path). Pragmatic: ship the generic table alongside it. The narrow table keeps firing for `EDITED_AFTER_SENT` (back-compat); the new FE reads only the generic one. A future cleanup story can migrate.
- **`actorUserId` nullable.** Stripe webhooks have no human actor. The metadata captures `externalProvider` + `externalId` so the UI renders "Stripe (webhook)" gracefully. Same pattern any audit log uses for system-fired events.
- **`actorRole` snapshotted at write time.** The actor's role at the moment of action — not the live role. If a user is later demoted, audit history correctly shows what they were when they did the thing.
- **Diff only, no full before/after snapshots.** Storing `before` + `after` JSONBs balloons row size for marginal auditor value. The diff has the answer to "what changed". If a future compliance ask needs full snapshots, add columns then.
- **No CREATE audit for invoices.** Every draft invoice creates a row — auditing that doubles writes for no signal beyond `createdAt` + `createdByUserId` already on the row. Easy to add later if compliance asks.
- **`ROLE_CHANGED` action shipped without producer.** No `PATCH /users/:id` endpoint exists yet (the team module only has `/users/me` profile + `/invite`). The schema includes the action so the producer is one line when that endpoint lands. Documented here so the next reader doesn't grep in vain.
- **Audit writes inside the existing tx, not after.** Preserves the same atomicity contract as Story 9.4's notification fan-out: a producer failure rolls back the business write. Pref: refuse the action over silently losing the audit signal.
- **ADMIN+ only, not MEMBER.** Audit data shows everyone's activity — sales reps shouldn't see what their owner did. Matches how the rest of the money side is gated.
- **`onDelete: SetNull` on actor FK** (not Cascade). Removing a user from the tenant must NOT vacuum their audit history. The list UI renders the actor as "Removed user" when null AND `metadata.source` isn't `stripe-webhook`.
- **`SettingsTabs` role-gates the tab, not the route.** Defense in depth: the route (`/settings/audit-log`) is also behind `requireRole('ADMIN')` server-side. Hiding the tab is only UX; trying to hit the URL as a MEMBER returns 403 from the API, which the client-side error handler already toasts.
- **Pagination via the existing `paged()` envelope.** No new pagination primitive — the `Pagination` UI component already handles `meta.total`/`meta.page`/`meta.limit`.
- **Filter by `entityId` is supported but the UI doesn't surface it as a dropdown** (would mean fetching every invoice/payment id — too much). It's queryable via the API (`?entityId=<uuid>`) so a deeplink from an invoice detail page → "audit history for this invoice" is a one-line link when we want it (P2).
