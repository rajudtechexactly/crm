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

**Jira ID:** `3.1 + 3.2 + 3.4` · **Epic:** CRM — Leads & Contacts · **Priority / Points:** `P0 | 13`
**Title:** Lead Management — CRUD + Search/Filter + Assignment
**Description:** Full lead lifecycle in one story: create/list/view/update/delete with status (NEW/CONTACTED/QUALIFIED/LOST), text search across name/email/phone, filter by status/assignee/date, assign to teammates, and a "My Leads" view. A usable lead module needs all three together.
**Acceptance Criteria:**
- POST `/leads` creates a lead tied to caller's tenant (auto-injected by extension).
- GET `/leads?page=2&limit=20` returns a paginated response with `meta:{page,limit,total}`.
- Updating with an invalid `status` returns 400 VALIDATION_ERROR.
- Search `?q=Rahul` across 1000 leads returns matches in <500ms.
- `?status=QUALIFIED&assigneeId=X` filters to matches only.
- OWNER/ADMIN can assign a lead to any tenant member; assignee must belong to the same tenant.
- MEMBER calling `?mine=true` sees only leads where `assigneeId = self`.

---

## 2. Context Check
- **Deps:** 2.2+2.3 (tenant ctx + Prisma extension auto-scopes `Lead`), 1.5 (`requireRole`), 1.6 (members exist).
- **Migrations:** `add_leads` — new `LeadStatus` enum + `leads` table with FKs to `tenants` / `users` (createdBy, assignee), composite index on (`tenant_id`,`status`,`created_at`), btree indexes on `assignee_id` and `LOWER(email)`/`LOWER(name)` for search.
- **Env:** none.
- **New infra:** `Lead` added to `TENANT_SCOPED_MODELS` · pagination helper `parsePaging(q)` shared in `shared/paging.ts` · `GET /users` (tenant-member list for assignee picker, ADMIN+ for full list, MEMBER sees self only).
- **FE:** `LeadsListPage` (table + search + filters + paging) · `CreateLeadDialog` · `LeadDrawer` (view/edit) · `StatusPill` + `AssigneePicker` reusable · `Pagination` + `Badge` shared UI components · Leads nav link in topbar.

## 3. Files to Touch
| Layer | Path |
|---|---|
| DB | `packages/db/prisma/schema.prisma` (add `LeadStatus` enum + `Lead` model) · `packages/db/prisma/migrations/<ts>_add_leads/migration.sql` |
| Shared | `packages/shared-types/src/lead.ts` (export from `index.ts`) — schemas + DTOs + paging |
| API | `apps/api/src/shared/db.ts` (register `"Lead"`) · `apps/api/src/shared/paging.ts` · `apps/api/src/modules/leads/{schema,service,controller,routes}.ts` · `apps/api/src/modules/users/{controller,routes,service}.ts` (add `list()`) · `apps/api/src/app.ts` (mount `/leads`) |
| Tests | `apps/api/src/modules/leads/{lead-crud,lead-search-filter,lead-assign,lead-isolation}.test.ts` · `apps/api/src/modules/users/list-members.test.ts` |
| FE | `apps/web/src/features/leads/{api/{useLeads,useLead,useCreateLead,useUpdateLead,useDeleteLead,useAssignLead}.ts,pages/LeadsListPage.tsx,components/{CreateLeadDialog,LeadDrawer,StatusPill,AssigneePicker,LeadFilters}.tsx,schema.ts}` · `apps/web/src/features/team/api/useMembers.ts` · `apps/web/src/shared/ui/{Badge,Pagination,Textarea}.tsx` · `apps/web/src/app/{router,AppShell}.tsx` |
| Postman | EPIC 3 folder: Create / List+Filter / Get / Update / Delete / Assign Lead · List Members |

## 4. Implementation Steps
**BE:**
1. **Schema + migration**: `enum LeadStatus { NEW CONTACTED QUALIFIED LOST }`. `Lead` fields: `id`, `tenantId`, `name` (1–120), `email?`, `phone?`, `company?` (≤120), `source?` (≤80), `status @default(NEW)`, `assigneeId? → User`, `createdByUserId → User`, `notes?` (≤2000), timestamps. Indexes: `(tenantId,status,createdAt desc)`, `(tenantId,assigneeId)`, `(tenantId,name)`, `(tenantId,email)`. Run `prisma migrate dev --name add_leads`.
2. **shared-types/lead.ts**: `leadCreateSchema` (name required, email/phone normalized), `leadUpdateSchema` (partial), `leadAssignSchema` (`assigneeId: uuid|null`), `leadListQuerySchema` (`page≥1`, `limit 1–100 default 20`, `q?`, `status?`, `assigneeId?|"unassigned"|"me"`, `mine?`, `sort: createdAt|name|status:asc|desc default createdAt:desc`), `Lead` DTO, `MemberDTO`.
3. **shared/db.ts**: add `"Lead"` to `TENANT_SCOPED_MODELS`. **shared/paging.ts**: `parsePaging` → `{skip,take}`; `paged(rows,total,query)` → standard envelope with `meta`.
5. **leads/service.ts**: `create` (auto `tenantId` via extension; stamps `createdByUserId=ctx.userId`; verifies `assigneeId` is in tenant if provided), `list(query,ctx)` (build `where` from q→ILIKE on name/email/phone; status; `mine→assigneeId=ctx.userId`; otherwise filter; uses `findMany`+`count` in `$transaction` for total), `byId`, `update`, `remove`, `assign(id,assigneeId,ctx)`.
6. **leads/routes.ts**: all `...requireTenant`; CRUD + list any role; `delete` and `/assign` gated by `requireRole('ADMIN')`. Mount at `/leads`.
7. **users module**: `GET /users` returns `{id,email,role}[]` for the same tenant (ADMIN+ sees all, MEMBER sees only self). Used by AssigneePicker.
8. **Tests**: lead-crud (create/get/update/delete + 400 VALIDATION_ERROR on bad status) · lead-search-filter (seed 1000 rows in tx, assert `?q=Rahul` <500ms via `expect(elapsed).toBeLessThan(500)` + filter combinations) · lead-assign (ADMIN ok, MEMBER 403, foreign-tenant assignee 422 ASSIGNEE_NOT_IN_TENANT, `mine=true` returns own only) · lead-isolation (tenant A bearer cannot read/update/delete tenant B's lead — 404 each).

**FE:**
1. **Shared UI**: `Badge` (variant per status color), `Pagination` (page jump + total), `Textarea`. Status palette: NEW=slate, CONTACTED=blue, QUALIFIED=emerald, LOST=rose.
2. **`useMembers`**: `useQuery(['team','members'])` → `GET /users`.
3. **Hooks**: `useLeads(query)` (key `['leads','list',query]`), `useLead(id)`, mutations invalidate `['leads','list']`. Optimistic on `useUpdateLead` and `useAssignLead` (low-risk); pessimistic on `useDeleteLead` with typed-confirm dialog.
4. **`LeadsListPage`**: eyebrow→headline→subhead, top toolbar (search input + status `Select` + assignee `Select` (Anyone/Me/Unassigned/<member>) + "+ New lead"), data-dense table (Name·Email·Status·Assignee·Created), `StatusPill`, avatar chip for assignee, hover-lift rows, server-paginated, skeleton loads, illustrated empty state when zero rows.
5. **`CreateLeadDialog`**: RHF + zod, leading-icon inputs, sonner success/error, field errors via `setError`. Reset and close on success.
6. **`LeadDrawer`** (right-side slide-in panel built on existing `Dialog` styling — full-height, max-w-md): tabbed View / Edit. Inline `AssigneePicker` (ADMIN+) and `StatusPill` quick-change. Delete button at bottom (OWNER/ADMIN, typed-confirm).
7. **Router + AppShell**: `/leads` → `LeadsListPage`; topbar adds "Leads" `NavLink` next to Settings.

## 5. Acceptance Verification
| AC | Proof |
|---|---|
| 1 | `lead-crud.test.ts::POST /leads → 201, row has tenantId=A` |
| 2 | `lead-crud.test.ts::list paginates → page=2,limit=20 returns rows 21–40 with meta.total=100` |
| 3 | `lead-crud.test.ts::PATCH /leads/:id with status="BOGUS" → 400 VALIDATION_ERROR` |
| 4 | `lead-search-filter.test.ts::seed 1000 + ?q=Rahul → matches in <500ms (elapsed assert)` |
| 5 | `lead-search-filter.test.ts::?status=QUALIFIED&assigneeId=X → only matches` |
| 6 | `lead-assign.test.ts::ADMIN PATCH /leads/:id/assign {assigneeId:M} → 200, row updated; foreign-tenant id → 422 ASSIGNEE_NOT_IN_TENANT; MEMBER → 403` |
| 7 | `lead-assign.test.ts::MEMBER GET /leads?mine=true → only own assigned leads` |

## 6. Definition of Done
**BE:** schema + migration applied · `Lead` registered in `TENANT_SCOPED_MODELS` · 6 lead endpoints + `GET /users` shipped · all new tests + `lead-isolation` (tenant A cannot read B's leads) green · 68+ existing tests still green · ESLint clean.
**FE:** `LeadsListPage` (search/filter/paging/create) + `LeadDrawer` (view/edit/assign/delete) work end-to-end · status pills + assignee chips · sonner on every action · skeleton loads · empty state · web typecheck clean.
**Ship:** Postman EPIC 3 folder (7 requests) · API+web typecheck clean · PR linked to Jira `3.1+3.2+3.4`.

## 7. Notes / Decisions
- **Search via `ILIKE '%q%'`** on name/email/phone — fast enough at <500ms for 1000 rows on btree indexes. `pg_trgm` GIN deferred to perf story.
- **Per-user data scoping NOT enforced server-side** — MEMBER can list all tenant leads; `?mine=true` is a filter, not a gate. Strict per-user RBAC lands in EPIC 17.
- **Assignee validation**: service checks `assigneeId` belongs to `ctx.tenantId` — clean 422 `ASSIGNEE_NOT_IN_TENANT` instead of a cross-tenant FK 500.
- **Pagination meta in `meta`**, not `data` — keeps the envelope clean; FE `Pagination` reads `total` without unwrapping rows.
- **Hard-delete in P1**; soft-delete waits for the activity-log story.
