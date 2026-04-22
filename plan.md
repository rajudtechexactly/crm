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

**Jira ID:** `3.5` · **Epic:** CRM — Leads & Contacts · **Priority / Points:** `P1 | 5`
**Title:** Lead Activity Timeline (notes / calls / meetings, soft-delete with ADMIN visibility)
**Description:** Log lightweight activities against a lead — notes, calls, meetings — and read them back as a chronological timeline. Deletes are soft so the audit trail survives; only ADMIN+ can see deleted items.
**Acceptance Criteria:**
- Adding an activity (`POST /leads/:id/activities`) makes it appear at the top of `GET /leads/:id/activities` ordered by `occurredAt desc`.
- Deleting an activity sets `deletedAt`/`deletedByUserId` and hides it from MEMBER lists; ADMIN+ sees it (faded) when listing with `?includeDeleted=true`.

---

## 2. Context Check
- **Deps:** 2.2+2.3 (tenant ctx + extension), 1.5 (RBAC), 3.1+3.2+3.4 (Lead exists).
- **Migrations:** `add_lead_activities` — new `LeadActivityType` enum (`NOTE`, `CALL`, `MEETING`) + `lead_activities` table (`tenant_id`, `lead_id`, `type`, `body`, `occurred_at`, `created_by_user_id`, `deleted_at?`, `deleted_by_user_id?`, timestamps); composite index `(tenant_id, lead_id, occurred_at desc)`.
- **Env:** none.
- **New infra:** `LeadActivity` added to `TENANT_SCOPED_MODELS` · service helper `requireLeadInTenant(leadId)` reused across endpoints · soft-delete filter applied at service layer (NOT a global Prisma filter — kept explicit so the ADMIN escape hatch stays obvious).
- **FE:** `ActivityTimeline` block inside `LeadDrawer` (above the Save section): activity composer (type select + body textarea + datetime), reverse-chronological list, type icons + author avatar chip, "Show deleted" toggle visible only to ADMIN+, inline delete on each entry (soft-confirm).

## 3. Files to Touch
| Layer | Path |
|---|---|
| DB | `packages/db/prisma/schema.prisma` (add `LeadActivityType` + `LeadActivity`) · `packages/db/prisma/migrations/<ts>_add_lead_activities/migration.sql` |
| Shared | `packages/shared-types/src/leadActivity.ts` (export from `index.ts`) — schemas + DTOs |
| API | `apps/api/src/shared/db.ts` (register `"LeadActivity"`) · `apps/api/src/modules/leads/activities/{schema,service,controller,routes}.ts` · `apps/api/src/modules/leads/routes.ts` (mount `/:id/activities`) |
| Tests | `apps/api/src/modules/leads/activities/{activity-crud,activity-soft-delete,activity-isolation}.test.ts` |
| FE | `apps/web/src/features/leads/api/{useLeadActivities,useCreateLeadActivity,useDeleteLeadActivity}.ts` · `apps/web/src/features/leads/components/{ActivityTimeline,ActivityComposer,ActivityItem}.tsx` · `apps/web/src/features/leads/components/LeadDrawer.tsx` (mount timeline) |
| Postman | EPIC 3 folder: List / Create / Delete activity (3 requests, nested under `{{leadId}}`) |

## 4. Implementation Steps
**BE:**
1. **Schema + migration**: enum `LeadActivityType { NOTE CALL MEETING }`. `LeadActivity` fields `id`, `tenantId @db.Uuid`, `leadId @db.Uuid`, `type`, `body String` (≤4000), `occurredAt @default(now())`, `createdByUserId`, `deletedAt?`, `deletedByUserId?`, timestamps. Index `(tenantId, leadId, occurredAt(sort: Desc))`. Hand-write SQL into `migrations/<ts>_add_lead_activities/migration.sql`; `prisma migrate deploy` against dev + `crm_test`.
2. **shared-types/leadActivity.ts**: `LEAD_ACTIVITY_TYPES`, `leadActivityCreateSchema` (`type` enum, `body` 1–4000, `occurredAt` optional ISO date), `leadActivityListQuerySchema` (`includeDeleted?: bool` default false, paging optional), `LeadActivity` DTO with `deletedAt`, `deletedByUserId`, expanded `createdBy:{id,email,name}`, `deletedBy?`.
3. **shared/db.ts**: add `"LeadActivity"` to `TENANT_SCOPED_MODELS`.
4. **leads/activities/service.ts**: `create(ctx, leadId, input)` — verify lead exists in tenant via auto-scoped `findFirst` (404 cross-tenant), then create activity (extension auto-stamps `tenantId`). `list(ctx, leadId, query)` — verify lead, build where: `{ leadId, ...(query.includeDeleted && hasRole(ctx.role, "ADMIN") ? {} : { deletedAt: null }) }`, order `occurredAt desc`. `softDelete(ctx, leadId, activityId)` — verify exists, **enforce: caller is the author OR `hasRole(ctx.role, "ADMIN")`** (else 403 `CANNOT_DELETE_OTHERS_ACTIVITY`); update `deletedAt = now()`, `deletedByUserId = ctx.userId`. No hard-delete endpoint.
5. **leads/activities/routes.ts**: child router mounted at `/leads/:leadId/activities` — `GET /` (any authed), `POST /` (any authed), `DELETE /:activityId` (any authed; service enforces author-or-ADMIN). Use `mergeParams: true` so `req.params.leadId` flows in.
6. **leads/routes.ts**: `leadsRouter.use("/:leadId/activities", activitiesRouter)`.
7. **Tests**: activity-crud (create + list ordered by `occurredAt desc` + `created_by` expanded), activity-soft-delete (MEMBER deletes own → 200 + row hidden from later list; MEMBER tries to delete another's → 403; ADMIN deletes anyone's → 200; ADMIN `?includeDeleted=true` → faded rows returned with `deletedAt` populated), activity-isolation (tenant A → 404 on B's lead activity endpoints).

**FE:**
1. **Hooks**: `useLeadActivities(leadId, includeDeleted)` keyed `['leads','detail',leadId,'activities',{includeDeleted}]`; `useCreateLeadActivity` (optimistic prepend); `useDeleteLeadActivity` (pessimistic; invalidates the activities list).
2. **`ActivityComposer`**: small RHF + zod form pinned to the top — `Select` (Note/Call/Meeting), `Textarea` (4-line), datetime input defaulting to "now", "Add" button. sonner success/error.
3. **`ActivityItem`**: row with type icon (`StickyNote`/`Phone`/`CalendarCheck2`), author chip + "added X ago" relative timestamp, body in slate-700, inline delete button (visible if author OR ADMIN+). Deleted rows render with reduced opacity + "Deleted by X · <relative>" footer.
4. **`ActivityTimeline`**: composer + reverse-chronological list + skeleton + empty state ("No activity yet — log a note above.") + ADMIN-only "Show deleted" `Checkbox` that toggles `includeDeleted`.
5. **`LeadDrawer`**: mount `<ActivityTimeline leadId={data.id} />` between the assignee/convert block and the form so it's the first thing users see when opening a lead.

## 5. Acceptance Verification
| AC | Proof |
|---|---|
| 1 | `activity-crud.test.ts::POST then GET /leads/:id/activities → returned[0].id matches the new id; multiple inserts come back ordered by occurredAt desc`. |
| 2 | `activity-soft-delete.test.ts::DELETE → row.deletedAt set; default GET hides it; ADMIN GET ?includeDeleted=true returns it with deletedAt + deletedByUserId; MEMBER GET ?includeDeleted=true ignores the flag and still hides`. |

## 6. Definition of Done
**BE:** schema + migration applied (dev + `crm_test`) · `LeadActivity` registered in `TENANT_SCOPED_MODELS` · 3 endpoints under `/leads/:leadId/activities` shipped · author-or-ADMIN delete guard · all new tests + isolation green · 113+ existing tests still green · ESLint clean.
**FE:** Timeline mounted in `LeadDrawer` · composer adds notes optimistically · ADMIN "Show deleted" toggles correctly · sonner on every action · web typecheck clean.
**Ship:** Postman EPIC 3 folder updated (List / Create / Delete activity) · API+web typecheck clean · PR linked to Jira `3.5`.

## 7. Notes / Decisions
- **Soft delete is service-layer, not a global Prisma filter** — keeping it explicit at the call site means the ADMIN escape hatch (`?includeDeleted=true`) can't be forgotten and reviewers can see exactly when soft-deleted rows are read.
- **Author-or-ADMIN delete** — MEMBER can correct their own typos but can't rewrite a teammate's history. Audit trail integrity matters more than convenience.
- **`occurredAt` is the timeline sort key**, not `createdAt` — lets the user backdate a call they forgot to log without polluting "newest first" order.
- **No hard-delete endpoint** for now — purge will land in a later admin/retention story with explicit OWNER confirmation.
- **Activities NOT exposed on `Contact`** in this story — contact timelines reuse the same model in a future story; for now the lead is the single home so we don't bake in the wrong shape.
