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

**Jira ID:** `10.2` · **Epic:** System Refinements (Phase 2) · **Priority / Points:** `P2 | 5`
**Title:** Soft Delete Across CRM Entities — `deleted_at` on Lead/Contact/Deal, default queries hide deleted, ADMIN+ trash toggle with restore
**Description:** Replace hard delete with `deleted_at`; default queries exclude soft-deleted rows.
**Acceptance Criteria:**
- Given a deleted lead, When the list is queried, Then the lead is excluded.
- Given an admin "trash" view, When opened, Then soft-deleted items are shown with a restore option.

---

## 2. Context Check
- **What exists going in.** Three CRM entities have hard-DELETE endpoints today: Leads (`DELETE /leads/:id`), Contacts (`DELETE /contacts/:id`), Deals (`DELETE /deals/:id`). `LeadActivity` already has its own soft-delete (`deletedAt` + `deletedByUserId`) with hide-by-default semantics and a `?includeDeleted=true` opt-in for ADMIN+ — that's the pattern to mirror. Invoices have `DELETE` (DRAFT-only) + `cancel` (state transition) — they stay out of scope (compliance: invoice numbers can't be reused, and `cancel` is the right concept for non-DRAFT). Payments are immutable.
- **Scope: Lead, Contact, Deal.** Three entities, three migrations rolled into one. The `lead_activities` soft-delete pattern stays unchanged (its semantics are already correct — ADMIN+ `?includeDeleted=true` flag, hidden in default lists).
- **Schema — two columns per entity:** `deletedAt: DateTime?` + `deletedByUserId: String?`. Same shape `LeadActivity` uses. The `deletedByUserId` makes the trash UI useful ("deleted by Mary 3 days ago"); `deletedAt` is the predicate column queries filter on. No new tables, no new enums — just three column-additions wrapped in one migration.
- **Where the filter lives — extension-level auto-injection, not service-level.** This mirrors how `TENANT_SCOPED_MODELS` works in `db.ts`: the Prisma `$extends` middleware appends `deletedAt: null` to every WHERE clause on soft-deletable models. The opposite (each service explicitly adds the filter) means a future engineer adding a new query just has to remember; one missed call leaks deleted items into a list the user thought was clean. Auto-injection makes "include deleted" the deliberate opt-in instead of "exclude deleted" being the easily-forgotten one.
- **Opt-in via AsyncLocalStorage helper, not via context flag.** The trash view needs to disable the auto-filter. Two options: (a) thread `includeDeleted` through every service signature, (b) wrap the call in a per-request scope using AsyncLocalStorage — same pattern `tenantContext` already uses. Going with (b): a small `runIncludeDeleted(fn)` helper sets a flag the extension reads. Keeps service signatures unchanged; the flag is read per-query, not per-call-site.
- **DELETE endpoints become soft.** `DELETE /leads/:id` etc. now sets `deletedAt = now()` + `deletedByUserId = ctx.userId`. Same 204 response, same RBAC, same idempotency expectations (deleting an already-deleted item → 404 because the default-filtered findFirst returns null). To re-delete a restored item, that's a fresh action.
- **New endpoint per entity:** `POST /:entity/:id/restore` (ADMIN+ only) — sets `deletedAt = null` + `deletedByUserId = null`. Idempotent: restoring a non-deleted item returns the row 200 (matches how mark-read works in 9.4). Looks up via `runIncludeDeleted` since the row is by definition hidden from the default scope.
- **List + detail accept `?includeDeleted=true`** (ADMIN+ only). Controller validates the flag against the caller's role — MEMBER passing `?includeDeleted=true` gets 403, not silent-ignore (silent-ignore would leak the existence of the trash to MEMBERs by way of unexpected counts). When set, the list call wraps in `runIncludeDeleted`. Detail view does the same so the trash UI can drill into a deleted lead's full record.
- **No new audit producer wiring in this story.** The `audit_log.action` enum from 10.1 doesn't include `RESTORED`, and adding lead/contact/deal audit producers is its own scope. Document in §7. The narrow soft-delete columns + `deletedByUserId` give us enough of an audit trail for now (the trash UI shows who deleted what, when).
- **RBAC summary:**
  - Anyone (MEMBER+) can soft-delete an entity (mirrors current hard-delete RBAC).
  - ADMIN+ can list with `?includeDeleted=true`, restore, and view a deleted detail page.
  - MEMBER passing `?includeDeleted=true` → 403 (not silent-ignore).
- **FE shape — in-list "Show deleted" toggle, not a separate /trash page.** The list pages (Leads, Contacts, Deals) get a small toggle at the top of the table, ADMIN+ only. When ON: list refetches with `?includeDeleted=true`, deleted rows render with a strikethrough + a "Restore" button replacing the row's normal actions. Keeps the entity context (you're viewing leads' trash, not "Trash" globally). A future "deleted in last 30 days" admin dashboard widget can come later if needed.
- **Visual indicator on deleted rows.** Subdued text color + strikethrough on the primary cell + a small "Deleted" badge in the row's status column (where applicable). Restore button is the only action; clicking opens an inline confirm ("Restore this lead?") to avoid a misclick.
- **Tests:** existing list/detail tests should remain green automatically because the auto-filter excludes deleted items by default (no test currently expects to see soft-deleted rows). The existing "delete then findFirst returns null" tests stay green for the same reason. The DB cleanup in `test/setup.ts` already truncates with `deleteMany` (no filter) — that hits hard delete at the DB level, no need to change.
- **Out of scope:** invoices (compliance — DRAFT delete stays hard, SENT uses `cancel`) · payments (immutable) · `lead_activities` (already has its own soft-delete; not touching) · auto-purge cron for old soft-deletes · permanent-delete endpoint (P3 — admin needs a real "this is gone forever" path eventually) · audit producer wiring for lead/contact/deal delete + restore (separate story; the audit_log enum needs `RESTORED` first) · bulk restore from trash · cascading restore (restoring a deal does NOT auto-restore its deleted contacts).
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
| DB | `packages/db/prisma/schema.prisma` (+ `deletedAt`/`deletedByUserId` on `Lead`, `Contact`, `Deal`) · `packages/db/prisma/migrations/<ts>_add_soft_delete_crm/migration.sql` |
| API (new) | `apps/api/src/shared/softDelete.ts` (`runIncludeDeleted` AsyncLocalStorage helper + `isIncludeDeleted()` reader) |
| API (modify) | `apps/api/src/shared/db.ts` (`SOFT_DELETABLE_MODELS` set + extension auto-injects `deletedAt: null` on WHERE_OPS unless the include-deleted scope is active) |
| API (modify) | `apps/api/src/modules/leads/{service,controller,routes,schema}.ts` — `remove` becomes soft, add `restore`, list/detail accept `?includeDeleted=true` |
| API (modify) | `apps/api/src/modules/contacts/{service,controller,routes,schema}.ts` — same shape |
| API (modify) | `apps/api/src/modules/deals/{service,controller,routes,schema}.ts` — same shape |
| API tests | `shared/softDelete.test.ts` (extension auto-filter on/off via the helper) · `modules/leads/lead-soft-delete.test.ts` (AC1 + AC2 + restore + RBAC) · `modules/contacts/contact-soft-delete.test.ts` · `modules/deals/deal-soft-delete.test.ts` |
| FE (new) | `apps/web/src/features/leads/api/useRestoreLead.ts` (and contact/deal equivalents — 3 small hooks) |
| FE (modify) | `apps/web/src/features/leads/pages/LeadsListPage.tsx` (+ "Show deleted" toggle, ADMIN+; restore button on deleted rows) |
| FE (modify) | `apps/web/src/features/contacts/pages/ContactsListPage.tsx` (same) |
| FE (modify) | `apps/web/src/features/deals/pages/DealsListPage.tsx` (same) |
| FE (modify) | `apps/web/src/features/{leads,contacts,deals}/api/use*List.ts` — accept and forward `includeDeleted` query param |
| FE (modify) | `packages/shared-types/src/{lead,contact,deal}.ts` — add `deletedAt` and `deletedByUserId` optional fields to the DTOs |
| Postman | EPIC 10 — 3 restore endpoints + 3 list-with-trash examples |

## 4. Implementation Steps
**DB:**
1. **Schema** — for each of `Lead`, `Contact`, `Deal`, append:
   ```prisma
   deletedAt        DateTime? @map("deleted_at") @db.Timestamptz(6)
   deletedByUserId  String?   @map("deleted_by_user_id") @db.Uuid
   deletedBy        User?     @relation("<entity>DeletedBy", fields: [deletedByUserId], references: [id], onDelete: SetNull)
   @@index([tenantId, deletedAt])
   ```
   - The `User` model gains three new back-relations: `leadsDeleted`, `contactsDeleted`, `dealsDeleted` (each scoped via the named relation).
2. **Migration** `<ts>_add_soft_delete_crm` — `ALTER TABLE` ×3 to add the two columns + the index per table + the FK on each `deleted_by_user_id` (`ON DELETE SET NULL`).

**BE:**
1. **`shared/softDelete.ts`** (new) — small AsyncLocalStorage helper:
   ```ts
   const includeDeletedStorage = new AsyncLocalStorage<true>();
   export function runIncludeDeleted<T>(fn: () => Promise<T>): Promise<T> {
     return includeDeletedStorage.run(true, fn);
   }
   export function isIncludeDeleted(): boolean {
     return includeDeletedStorage.getStore() === true;
   }
   ```
2. **`shared/db.ts`** — add `SOFT_DELETABLE_MODELS = new Set(['Lead', 'Contact', 'Deal'])`. In the `$allOperations` middleware, after the tenantId injection and before `query(args)`, branch:
   - If `model in SOFT_DELETABLE_MODELS` AND operation in `WHERE_OPS` AND `!isIncludeDeleted()`, append `deletedAt: null` to `a.where`. (For `upsert`, also append it to `a.where`; the `create` arm doesn't need it since new rows have `deletedAt: null` by default.)
3. **Per-entity service updates** (Lead / Contact / Deal — same shape):
   - `remove(ctx, id)` — replace the existing `prisma.<entity>.delete` with `prisma.<entity>.update({ where: { id }, data: { deletedAt: new Date(), deletedByUserId: ctx.userId } })`. Existing not-found-throws unchanged.
   - `restore(ctx, id)` — new function. Wrap in `runIncludeDeleted` so the find-first reaches the deleted row. If already non-deleted, return the row unchanged (idempotent). Otherwise `update({ where: { id }, data: { deletedAt: null, deletedByUserId: null } })`.
   - `list(ctx, query)` — query schema gains `includeDeleted?: boolean` (coerced); the controller wraps the list call in `runIncludeDeleted` if true. The auto-filter is the default; the wrap is the opt-in.
   - `byId(ctx, id, opts?)` — same opt-in pattern.
4. **Per-entity controller updates** — `restore` controller; the list/detail controllers check the `?includeDeleted=true` flag and verify `ctx.role` is OWNER/ADMIN before calling `runIncludeDeleted`. MEMBER passing the flag → 403 `INCLUDE_DELETED_FORBIDDEN`.
5. **Per-entity routes** — `POST /:id/restore` (`requireTenant` + `requireRole('ADMIN')` + uuid validation).
6. **No test/setup.ts change.** The truncation in `beforeEach` already calls `deleteMany()` which hits the row regardless of `deletedAt`, and the truncation runs OUTSIDE any per-test scope so the AsyncLocalStorage flag isn't set anyway.

**Tests (4 new files, ~14 cases):**
1. **`shared/softDelete.test.ts`** (3 cases):
   - Without scope: querying a soft-deleted lead via `prisma().lead.findMany` returns []. (Asserts the extension auto-filter.)
   - Inside `runIncludeDeleted`: same query returns the row.
   - Auto-filter doesn't apply to non-soft-deletable models (e.g. `Invoice`).
2. **`modules/leads/lead-soft-delete.test.ts`** (~5 cases — covers AC1 + AC2 + RBAC):
   - **AC1**: `DELETE /leads/:id` then `GET /leads` → list excludes the deleted lead (200, count=N-1).
   - **AC2**: `GET /leads?includeDeleted=true` as ADMIN → returns N rows, deleted one carries non-null `deletedAt` + `deletedByUserId`.
   - `POST /leads/:id/restore` as ADMIN → 200, lead is back in default list.
   - `POST /leads/:id/restore` MEMBER → 403.
   - `GET /leads?includeDeleted=true` MEMBER → 403 `INCLUDE_DELETED_FORBIDDEN`.
3. **`modules/contacts/contact-soft-delete.test.ts`** (~3 cases — same shape, lighter coverage since the pattern is shared):
   - Soft delete + default list excludes.
   - `?includeDeleted=true` ADMIN includes.
   - Restore round-trip.
4. **`modules/deals/deal-soft-delete.test.ts`** (~3 cases — same shape).

**FE:**
1. **`shared-types`** — add `deletedAt: string | null` and `deletedByUserId: string | null` to `Lead`, `Contact`, `Deal` DTOs.
2. **`features/leads/api/useLeadsList.ts`** (and contact/deal counterparts) — accept `includeDeleted: boolean` in the query; key it into the React Query cache key so toggling refetches.
3. **`features/leads/api/useRestoreLead.ts`** (new, plus contact/deal counterparts):
   ```ts
   useMutation({ mutationFn: (id) => api.post(`/leads/${id}/restore`), onSuccess: () => qc.invalidateQueries({ queryKey: ['leads', 'list'] }) });
   ```
4. **List pages** — add a small "Show deleted" `<Switch>` (admin-only via `useCurrentRole()`) at the top of each list page. When ON, pass `includeDeleted: true` to the list hook + render deleted rows with:
   - `text-slate-400 line-through` on the primary cell.
   - A small "Deleted" badge in the status column (or wherever appropriate).
   - Replace the row's normal action menu with a single "Restore" button.
   - Inline confirm before firing the restore mutation ("Restore this lead?").
5. **No new route** — toggle lives inside the existing list pages.

## 5. Acceptance Verification
| AC | Proof |
|---|---|
| 1 — deleted lead excluded from list | `lead-soft-delete.test.ts::AC1 → soft-delete + default list excludes`. Manual: delete a lead from the list page; refresh → it's gone. With "Show deleted" OFF, it stays hidden. |
| 2 — admin trash view shows deleted with restore option | `lead-soft-delete.test.ts::AC2 → ?includeDeleted=true returns deleted with deletedAt populated` + `restore round-trip`. Manual: as OWNER, flip "Show deleted" ON → deleted lead reappears with strikethrough + Restore button → click Restore → row goes back to active state. |

## 6. Definition of Done
**DB:** `deletedAt` + `deletedByUserId` columns on `leads`, `contacts`, `deals` with `(tenantId, deletedAt)` indexes; FK SetNull on the deletedBy user.
**BE:** Prisma extension auto-filters soft-deleted rows out of WHERE_OPS unless `runIncludeDeleted` scope is active · `softDelete.ts` AsyncLocalStorage helper exported · DELETE endpoints on leads/contacts/deals now soft-delete · 3 new POST `/restore` endpoints (ADMIN+) · 14 new tests + ACs green · existing 322 still green; total ~336 · ESLint + typecheck clean.
**FE:** "Show deleted" toggle on Leads / Contacts / Deals list pages (ADMIN+ only) · deleted rows render with strikethrough + Restore button · inline confirm before restore · web typecheck clean.
**Ship:** Postman EPIC 10 + 6 new entries (3 restore + 3 list-with-trash examples) · PR linked to Jira `10.2`.

## 7. Notes / Decisions
- **Extension-level auto-filter, not service-level.** Mirrors how tenant scoping is enforced — the only place the filter can be bypassed is via the explicit `runIncludeDeleted` scope. Service-level filtering would let a future engineer add a new query and silently leak deleted items.
- **AsyncLocalStorage opt-out, not a context flag.** Adding `includeDeleted` to the tenant context type would mix auth identity with request flags. A separate ALS for this feature keeps the context focused on "who is this caller". Same pattern would be cheap to copy if we need other scoped flags later.
- **MEMBER passing `?includeDeleted=true` → 403, not silent-ignore.** Silent-ignore would hide the existence of the trash from MEMBERs by way of unexpected counts ("why does ADMIN see 50 leads and I see 47?"). The 403 makes the policy clear.
- **No `RESTORED` audit action / no audit producer wiring for these entities.** The audit_log enum from 10.1 doesn't include RESTORED, and adding lead/contact/deal audit producers is its own scope. The `deletedByUserId + deletedAt` columns give us enough of an audit trail for the trash UI today (shows who deleted what, when). When the audit story for these entities lands, it adds RESTORED + the producer wiring in one shot.
- **Restore is idempotent.** Restoring a non-deleted entity returns the row 200 (matches mark-read in 9.4). Two ADMIN tabs racing to restore the same row both succeed without a 409.
- **Cascading restore is NOT done.** Restoring a deal does not auto-restore its deleted contacts. If the user wants the contact back too, they restore it explicitly. Cascading restore is a UX trap (it can resurrect things the user didn't realize were tied) and a P3 question.
- **No permanent-delete endpoint.** Soft-delete is the only delete in this story. Admins eventually need a "purge" (and a retention cron) but that's a separate compliance/UX conversation.
- **Invoices stay hard-delete (DRAFT only) + cancel.** Invoice numbering is sequential per tenant per year for GST compliance — a "deleted but restorable" invoice would create gaps that only become visible if restored, which is a worse outcome than hard-delete + cancel-for-SENT. Leaving the existing semantics alone.
- **`lead_activities` already has soft-delete with `deletedAt + deletedByUserId`.** Pattern copied here verbatim. The activities module's controller already has the `?includeDeleted=true` flag for ADMIN+ — its implementation is service-level filtering, not extension-level. We don't backport extension-level for activities in this story (no breakage; just stylistic divergence). Future cleanup.
- **Auto-filter applies to `WHERE_OPS` only.** `create` doesn't need it (new rows are non-deleted by default); `createMany` ditto. `upsert` is in WHERE_OPS so the where-clause arm gets the filter and a CREATE-arm hit produces a fresh non-deleted row — desired semantics.
- **Tests stay green by default.** Existing list/detail/CRUD tests don't currently expect to see soft-deleted rows; the auto-filter just makes that the default. The "delete then findFirst returns null" tests still pass because the auto-filter excludes the just-soft-deleted row from the followup query.
