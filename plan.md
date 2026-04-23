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

**Jira ID:** `7.2` · **Epic:** CRM — Deals Pipeline · **Priority / Points:** `P0 | 8`
**Title:** Kanban Board UI — drag-and-drop deals across stages
**Description:** A second view on `/deals` — one column per active stage (`Lead In, Qualified, Proposal, Negotiation, Won, Lost` in the default pipeline), each column lists its deals as cards, drag a card to another column to move stages. Optimistic FE update; the existing `PATCH /deals/:id` already writes the stage-history row and flips status + `actualCloseDate` when the target stage is `isWon`/`isLost`. Won/Lost transitions get a typed-confirm gate so they don't fire from a fat-finger drag. **Pure FE story — backend stays as shipped in 7.1+7.3.**
**Acceptance Criteria:**
- Given a deal in `PROSPECT` (any non-terminal stage), When dragged to `QUALIFIED` (any other non-terminal stage), Then stage updates and persists.
- Given a deal moved to `WON`, When confirmed, Then `closed_at` (`actualCloseDate`) timestamp set.

---

## 2. Context Check
- **Deps:** 7.1+7.3 (`PATCH /deals/:id` with `stageId` change already writes history + sets `status='WON'/'LOST'` + `actualCloseDate` when entering a terminal stage). `useDealStages` + `useDeals` hooks already shipped.
- **No BE work** — the contract is already complete. AC2's "closed_at" lands as `actualCloseDate` on the Deal row (the existing `service.update()` derives it from the destination stage's `isWon`/`isLost` flags).
- **DnD library:** add `@dnd-kit/core` + `@dnd-kit/sortable` (~12 KB gzipped, tree-shakeable, accessibility built in via keyboard sensor). Picked over `react-beautiful-dnd` (deprecated, unmaintained) and `react-dnd` (heavier API + HTML5 backend quirks on mobile). dnd-kit is the modern standard for drag-between-lists.
- **Data fetching:** kanban needs ALL open deals at once (no per-column pagination — would break drag UX). `useDeals` already supports `limit=100` (max). For P1 cap at limit=100; if a tenant has >100 open deals the kanban shows a warning + link to switch to the table view. P2: virtual-scroll columns with `@tanstack/react-virtual`.
- **Optimistic update:** on drop, immediately move the card to the new column in the React Query cache via `qc.setQueryData`, then fire `useUpdateDeal`. On error: roll back the cache + show a sonner toast. The existing `useUpdateDeal` already invalidates `['deals','list']` on success — for kanban we want `setQueryData` instead so the column doesn't flicker through a refetch.
- **Won/Lost confirm gate:** moving INTO a stage where `isWon` or `isLost` opens a typed-confirm dialog ("type close" — same pattern as CancelInvoiceDialog/SuspendTenantDialog) before firing the PATCH. Drop is canceled if user dismisses. Reason: a misdrag onto Won writes `actualCloseDate` and the user's audit trail forever shows that closure event — irreversible from the UX POV.
- **View toggle:** the existing `/deals` page (table) gets a 2-button segmented control in the header — `Table` ↔ `Board`. State lives in `?view=board` query param so deep links work and refresh preserves choice.

## 3. Files to Touch
| Layer | Path |
|---|---|
| Deps | `apps/web/package.json` (+ `@dnd-kit/core`, `@dnd-kit/sortable`, `@dnd-kit/utilities`) |
| FE (new) | `apps/web/src/features/deals/components/{KanbanBoard,KanbanColumn,DealCard,ConfirmCloseDialog,ViewToggle}.tsx` · `apps/web/src/features/deals/api/useMoveDealOptimistic.ts` |
| FE (modify) | `apps/web/src/features/deals/pages/DealsListPage.tsx` (add ViewToggle in the header; render `<KanbanBoard>` when `?view=board`) |
| Postman | none — no new endpoints. |
| Tests | `apps/web/src/features/deals/components/KanbanBoard.test.tsx` (1 file, both ACs via component test — see §4) |

## 4. Implementation Steps
**FE:**
1. **Install** `@dnd-kit/core@^6` + `@dnd-kit/sortable@^8` + `@dnd-kit/utilities@^3`. Lockfile: `npm i --workspace=apps/web @dnd-kit/core @dnd-kit/sortable @dnd-kit/utilities`.
2. **`useMoveDealOptimistic.ts`** — wraps `useUpdateDeal` to add cache surgery:
   - `mutationFn: ({ dealId, toStageId }) => api.patch(...)`.
   - `onMutate({ dealId, toStageId })`: snapshot the current `['deals','list', queryKey]` cache; mutate it to move the deal to the new stage + recalc `weightedValueCents` against the new stage's probability (use `useDealStages` cache); return the snapshot.
   - `onError(_, __, ctx)`: restore the snapshot; toast "Couldn't move deal".
   - `onSuccess(deal)`: `qc.setQueryData(['deals','detail', deal.id], deal)`. Don't `invalidateQueries` — that would cause a full list refetch + flicker; the optimistic cache is already correct.
3. **`DealCard.tsx`** — sortable item via `useSortable({ id: deal.id })`. Renders title, value formatted (`formatCents`), contact name, owner avatar (initials), expectedCloseDate. Uses `transform`/`transition` from useSortable for the drag visual; `cursor-grab` → `cursor-grabbing`.
4. **`KanbanColumn.tsx`** — droppable container via `useDroppable({ id: stage.id })`. Header shows stage name + StagePill probability + count of deals in column. List of `DealCard` wrapped in `SortableContext`. Empty state: dashed-border drop zone "Drop here to move".
5. **`KanbanBoard.tsx`** — top-level. `DndContext` with `closestCorners` collision detection + `KeyboardSensor` + `PointerSensor`. Reads `useDealStages` + `useDeals({ limit: 100, status: 'OPEN' })` so closed deals don't clutter the board (dedicated columns still show for Won/Lost — but only the most-recent N closed deals). On `onDragEnd`:
   - If `over.id === active.dataset.stageId` → no-op.
   - Look up target stage; if `isWon || isLost` → open `ConfirmCloseDialog`, defer the mutation until confirm.
   - Else fire `useMoveDealOptimistic` immediately.
   - Wrap in horizontal-scroll container at `overflow-x-auto` with `snap-x` so columns stay aligned on mobile.
6. **`ConfirmCloseDialog.tsx`** — typed-confirm "type close" dialog. Body: "Closing this deal as **WON / LOST** stamps the actualCloseDate to today. This is permanent — the audit trail shows the closure event." Primary button color matches stage (emerald for Won, rose for Lost). On confirm: fires the deferred mutation. On cancel: drop reverts (no cache change).
7. **`ViewToggle.tsx`** — 2-button segmented control. Reads/writes `?view=board|table` via `useSearchParams`. Default = `table`.
8. **`DealsListPage.tsx`** — read `searchParams.get('view')`; if `board`, replace the table+filters card with `<KanbanBoard />`. Keep the eyebrow/title/CTA header common. Hide the `Status` filter when on board (the board itself splits by stage).
9. **Tests** `KanbanBoard.test.tsx` — DnD-kit interactions are notoriously hard to drive in jsdom (they use PointerEvents). Instead of simulating real drag, use the **internal handler approach**: render `<KanbanBoard>`, then call its `onDragEnd` directly via a `data-test-handle` ref OR extract `handleDragEnd(active, over)` as a pure function colocated in `KanbanBoard.tsx` and unit-test that. Two tests:
   - **AC1**: `handleDragEnd({ active: deal-A, over: stage-Qualified })` where deal-A.stageId = stage-LeadIn → `useMoveDealOptimistic.mutate` was called with `{ dealId: 'A', toStageId: 'qualified-id' }`, NO confirm dialog opened.
   - **AC2**: `handleDragEnd({ active: deal-B, over: stage-Won })` → confirm dialog opened (assert the rendered "type close" text); typing "close" + clicking confirm → mutation fires with target stageId.

## 5. Acceptance Verification
| AC | Proof |
|---|---|
| 1 | `KanbanBoard.test.tsx::drag from Lead In → Qualified fires the move mutation with the new stageId; no confirm gate`. The persistence (DB write + history row) is already proven by `deal-update-stage.test.ts` from Story 7.1+7.3. |
| 2 | `KanbanBoard.test.tsx::drag onto Won opens the confirm dialog; on confirm the move fires; existing API test (`deal-update-stage.test.ts::transition to Won → actualCloseDate set`) proves the persisted timestamp`. |

## 6. Definition of Done
**FE:** `?view=board` renders the kanban; cards drag-and-drop between columns with optimistic cache update + error rollback; Won/Lost transitions gated by typed-confirm dialog; keyboard a11y works (space → arrows → space); web typecheck clean; 2 component tests green.
**BE:** zero changes — relies on shipped 7.1+7.3 contract.
**Ship:** API+web typecheck clean · 235+ existing tests still green · PR linked to Jira `7.2`.

## 7. Notes / Decisions
- **Stage names in the AC are placeholder** — the Jira story shows `PROSPECT/QUALIFIED/...` but our default seeded pipeline (Story 7.1+7.3) uses `Lead In, Qualified, Proposal, Negotiation, Won, Lost`. The kanban renders whatever stages the tenant's `dealStage` rows define — "PROSPECT" in the AC is just illustrative of "any non-terminal source stage".
- **`@dnd-kit` over `react-beautiful-dnd`** — RBD is deprecated (Atlassian discontinued maintenance). dnd-kit is actively maintained, smaller, and ships keyboard a11y by default. Worth the breaking-change risk if RBD ever has to be replaced anyway.
- **Optimistic update + cache surgery, not invalidate** — invalidate would refetch the list, flicker the card back to its old column for ~150ms, then settle. Mutating the cache directly keeps the drag feeling instant. Rollback on error is a single `setQueryData` with the snapshot.
- **Confirm dialog ONLY for Won/Lost transitions** — every other stage move is reversible (you can drag back). Closing a deal stamps `actualCloseDate` which lives forever in the audit trail; even moving back out of Won later, the closure event remains in `dealStageHistory`. Worth a one-extra-click gate.
- **Cap board at limit=100 OPEN deals** — beyond that, the board UX falls apart anyway (scrolling 6 columns of 50+ cards). For tenants with more, the board shows a warning banner + link back to the table. P2: virtual-scroll columns.
- **Test strategy: pure handler, not jsdom DnD** — dnd-kit relies on PointerEvent + getBoundingClientRect, both painful in jsdom. Extracting `handleDragEnd(active, over, stages, deals)` as a pure function lets us test the decision logic (which mutation, with what args, does it open the confirm) without simulating the drag itself. Real-drag confidence comes from manual smoke; the contract stays under test.
**Title:** Deal CRUD with Stage History & Win Probability
**Description:** Deals link a contact (and optionally a lead) with a stage, a BigInt value, an owner, and an expected close date. Stages are per-tenant configurable rows with a probability 0–100; weighted forecast = `value × probability / 100`. Every stage transition (including the initial one on create) writes a `deal_stage_history` row — the append-only audit trail that powers future stage-velocity analytics (P3).
**Acceptance Criteria:**
- Given a contact, When creating a deal, Then deal is linked.
- Given a deal, When listed, Then includes stage, value, owner, contact name.
- Given a deal moved between stages, When transitioned, Then a history row is inserted.
- Given a stage with `probability=70`, When deal is in that stage, Then weighted forecast = value × 0.7.

---

## 2. Context Check
- **Deps:** 1.2+1.4 (auth + tenant context), 1.5 (RBAC — deal delete is ADMIN+), 3.3 (Contacts — primary link), 3.1 (Leads — optional link for pre-conversion deals), 6.1+ (envelope + validate + UUID-param schemas).
- **Migrations:** `add_deals` — three tables:
  - `deal_stages` — per-tenant pipeline config: `id, tenant_id, name, position int, probability int (0–100), is_won bool, is_lost bool, is_active bool, created_at, updated_at`. Uniq `(tenant_id, position)` so drag-reorder (P2) stays deterministic.
  - `deals` — `id, tenant_id, title, value_cents bigint, currency char(3) default 'INR', stage_id uuid NOT NULL, contact_id uuid NOT NULL, lead_id uuid NULL, owner_user_id uuid NOT NULL, expected_close_date date NULL, actual_close_date date NULL, status enum(OPEN|WON|LOST) default OPEN, created_by_user_id uuid, created_at, updated_at`. Index `(tenant_id, status, stage_id)` for list queries.
  - `deal_stage_history` — `id, tenant_id, deal_id, from_stage_id uuid NULL, to_stage_id uuid NOT NULL, moved_by_user_id uuid, note text NULL, created_at`. Append-only; no update / delete endpoint. Index `(tenant_id, deal_id, created_at desc)`.
  - **Default stages seeded per tenant** — inside `createWithOwner` AND via migration SQL for existing tenants. 6 rows: `Lead In (10%), Qualified (25%), Proposal (50%), Negotiation (70%), Won (100%, is_won=true), Lost (0%, is_lost=true)` at positions 1–6.
- **Env / infra:** none new. `Deal` + `DealStage` + `DealStageHistory` join `TENANT_SCOPED_MODELS` in the Prisma extension so auto-injection of `tenantId` holds.
- **Money:** `value_cents BigInt` following the invoices convention. `weightedValueCents = value_cents * probability / 100n` — BigInt math, rounded down (probability is integer 0–100, no fractional percentages in P1).
- **Stage transition semantics:** `service.update()` compares `existing.stageId` vs `input.stageId`; on change inside the tx it writes a history row + updates `status/actualCloseDate` if the new stage is `is_won`/`is_lost`. On create, always writes an initial row (`fromStageId=null`).
- **FE:** list + create + detail/edit form. Pipeline-kanban board is out of scope (that's 7.2). Stage-velocity analytics is out (P3).

## 3. Files to Touch
| Layer | Path |
|---|---|
| DB | `packages/db/prisma/schema.prisma` (+ `DealStage`, `Deal`, `DealStageHistory`, `DealStatus` enum; extend `Tenant` + `User` + `Contact` + `Lead` backrefs) · `packages/db/prisma/migrations/<ts>_add_deals/migration.sql` (dev + `crm_test`) |
| Shared | `packages/shared-types/src/deal.ts` (new — `DealCreateInput`, `DealUpdateInput`, `DealListQuery`, `DealListItem`, `DealDetail`, `DealStageDTO`, `DealStageHistoryEntry`) · re-export from `index.ts` |
| API (new module) | `apps/api/src/modules/deals/{service,controller,routes,schema,forecast}.ts` · `apps/api/src/modules/deals/stages/{service,controller,routes}.ts` |
| API (modify) | `apps/api/src/modules/tenants/repo.ts` (+ `seedDefaultDealStages(tx, tenantId)` called from `createWithOwner`) · `apps/api/src/shared/db.ts` or wherever `TENANT_SCOPED_MODELS` lives (add the 3 new models) · `apps/api/src/app.ts` (mount `/deals` + `/deal-stages`) |
| Tests | `apps/api/src/modules/deals/{deal-create,deal-list,deal-update-stage,deal-stages,deal-isolation}.test.ts` (5 files) |
| FE (new) | `apps/web/src/features/deals/{api/{useDeals,useDeal,useCreateDeal,useUpdateDeal,useDealStages}.ts,components/{StagePill,DealDrawer}.tsx,pages/{DealsListPage,DealFormPage}.tsx,schema.ts,utils/formatValue.ts}` |
| FE (modify) | `apps/web/src/app/{router.tsx,Sidebar.tsx}` (+ "Deals" nav item) |
| Postman | EPIC 7 folder: 8 requests — `List stages`, `List deals`, `Create deal`, `Get deal`, `Update deal (stage change)`, `Update deal (non-stage)`, `Delete deal`, `Forecast check (weighted)` |

## 4. Implementation Steps
**BE:**
1. **Prisma schema** — add enum `DealStatus { OPEN WON LOST }`. Add 3 models:
   - `DealStage { id, tenantId, name, position Int, probability Int (0–100), isWon Bool, isLost Bool, isActive Bool, ... @@unique([tenantId, position]), @@map("deal_stages") }`
   - `Deal { id, tenantId, title, valueCents BigInt, currency, stageId, contactId, leadId?, ownerUserId, expectedCloseDate Date?, actualCloseDate Date?, status DealStatus, createdByUserId, ..., @@index([tenantId, status, stageId]), @@index([tenantId, contactId]) }` + relations: `stage Stage`, `contact Contact` (Restrict), `lead Lead?` (SetNull), `owner User` (Restrict), `createdBy User` (Restrict), `history DealStageHistory[]`.
   - `DealStageHistory { id, tenantId, dealId, fromStageId?, toStageId, movedByUserId, note?, createdAt, @@index([tenantId, dealId, createdAt(sort:Desc)]) }`.
2. **Migration** `add_deals` — hand-write SQL (avoids prisma migrate dev interactive). Create the 3 tables + enum + indexes + FKs. Then seed default stages **for every existing tenant**:
   ```sql
   INSERT INTO deal_stages (id, tenant_id, name, position, probability, is_won, is_lost, is_active, created_at, updated_at)
   SELECT gen_random_uuid(), t.id, s.name, s.position, s.probability, s.is_won, s.is_lost, true, now(), now()
   FROM tenants t, (VALUES
     ('Lead In', 1, 10, false, false),
     ('Qualified', 2, 25, false, false),
     ('Proposal', 3, 50, false, false),
     ('Negotiation', 4, 70, false, false),
     ('Won', 5, 100, true, false),
     ('Lost', 6, 0, false, true)
   ) AS s(name, position, probability, is_won, is_lost);
   ```
3. **`TENANT_SCOPED_MODELS`** — add `dealStage`, `deal`, `dealStageHistory` so the Prisma extension auto-injects `tenantId` on create + where.
4. **shared-types/deal.ts** — Zod:
   - `dealCreateSchema { title (3–140), valueCents (BigInt-safe — accept `string|number`, coerce), currency (default 'INR'), stageId uuid, contactId uuid, leadId uuid optional, ownerUserId uuid optional (defaults to caller), expectedCloseDate ISO date optional }`.
   - `dealUpdateSchema = dealCreateSchema.partial()` except `contactId` immutable after create (compliance: pipeline audit needs stable party link).
   - `dealListQuerySchema { page, limit, stageId? uuid, ownerUserId? uuid, status? enum, q? text }`.
   - DTOs: `DealListItem { id, title, stageId, stageName, stageProbability, valueCents (string for JSON-safety), currency, weightedValueCents (string), ownerUserId, ownerName, contactId, contactName, status, expectedCloseDate, updatedAt }`. `DealDetail = DealListItem & { leadId, createdByUserId, createdAt, history: DealStageHistoryEntry[] }`.
5. **`deals/forecast.ts`** — pure `weight(valueCents: bigint, probability: number): bigint` → `(valueCents * BigInt(probability)) / 100n`. Trivially unit-testable; reused by list DTO mapper.
6. **`deals/service.ts`**:
   - `create(ctx, input)` — inside tx: validate stage belongs to tenant; verify contact exists (scoped client handles tenant filter); create deal; insert initial history (`fromStageId=null, toStageId=input.stageId, movedByUserId=ctx.userId`); if the new stage `isWon` → set `status=WON, actualCloseDate=today`; if `isLost` → `status=LOST, actualCloseDate=today`.
   - `update(ctx, id, input)` — load existing; if `input.stageId` present AND ≠ existing.stageId: verify new stage, insert history row, update status/actualCloseDate per stage flags inside the same tx. Non-stage updates bypass history.
   - `list(ctx, query)` — single query with `include: { stage: true, owner: { select: name,email }, contact: { select: name } }`; map to `DealListItem` with `weight()`.
   - `get(ctx, id)` — include stage + contact + owner + history (ordered desc).
   - `remove(ctx, id)` — hard delete (ADMIN+). Cascade via Prisma `onDelete: Cascade` on history.
7. **`deals/controller.ts` + `routes.ts`** — standard CRUD shape with `requireTenant` + `validate()` per-method + `uuidIdParamSchema` on `:id` routes. `POST /:id` and `PATCH /:id` bodies validated. DELETE requires `requireRole('ADMIN')`.
8. **`deals/stages/*`** — `GET /deal-stages` list (tenant-scoped), returns all active stages ordered by position. Create/update/reorder endpoints scaffolded but gated `P2` (out of this PR; ship read-only for 7.1+7.3). The seed at signup is what populates them.
9. **`tenants/repo.ts::createWithOwner`** — after creating tenant+user, call `seedDefaultDealStages(tx, tenant.id)` with the same 6-row list as the migration.
10. **`app.ts`** — mount `app.use('/deals', dealsRouter); app.use('/deal-stages', dealStagesRouter);`.
11. **Tests** (5 files):
   - `deal-create.test.ts`: happy path → returns DTO; validates contact belongs to tenant (404); validates stage belongs to tenant (404 STAGE_NOT_FOUND); initial history row inserted; Won-stage → status=WON + actualCloseDate set.
   - `deal-list.test.ts`: seed 3 deals across 2 stages → list returns stage/name/owner/contact fields; weightedValueCents math (value=1,000,000 cents @ 70% → 700,000); filter by `stageId`; paging.
   - `deal-update-stage.test.ts`: move stage → history row inserted with correct from/to/moverUserId; non-stage PATCH (title change) does NOT insert history; transition to Won stage → status=WON + actualCloseDate.
   - `deal-stages.test.ts`: GET /deal-stages returns the 6 seeded stages ordered by position; cross-tenant isolation (tenant A can't see tenant B's stages).
   - `deal-isolation.test.ts`: cross-tenant deal GET/PATCH/DELETE → 404.

**FE:**
1. **`features/deals/schema.ts`** — re-export zod schemas from `@crm/shared-types/deal`.
2. **`api/useDealStages`** — `GET /deal-stages`, 5-min staleTime (rarely changes).
3. **`api/useDeals`** — paginated list; params match the query schema.
4. **`api/useDeal`** — detail by id.
5. **`api/useCreateDeal` / `useUpdateDeal`** — mutations with cache invalidation of `['deals','list']` and patch of `['deals','detail',id]`.
6. **`components/StagePill.tsx`** — colored pill by stage position (`Lead In→slate, Qualified→blue, Proposal→indigo, Negotiation→amber, Won→emerald, Lost→rose`); tiny probability chip beside it (`70%`).
7. **`components/DealDrawer.tsx`** — slide-in panel with form + history timeline (oldest → newest).
8. **`pages/DealsListPage.tsx`** — table with stage pill, value (formatted ₹1,00,000), weighted value, owner, contact, expected close. Eyebrow + `New deal` primary CTA. Filter by stage + owner + status. Skeleton while loading.
9. **`pages/DealFormPage.tsx`** — create + edit; react-hook-form; on stage change, warn "Moving to Won closes the deal" if switching to a `isWon` stage.
10. **`utils/formatValue.ts`** — wrap the existing `formatRupees` from invoices (BigInt cents → `₹1,00,000.00`).
11. **Sidebar** — add `Deals` between `Leads` and `Contacts` (LucideIcon `TrendingUp`).
12. **Router** — `/deals` + `/deals/new` + `/deals/:id` inside the authed shell.

## 5. Acceptance Verification
| AC | Proof |
|---|---|
| 1 | `deal-create.test.ts::create with valid contactId → 201 + deal.contactId === seeded contact id; contactId from another tenant → 404 CONTACT_NOT_FOUND`. |
| 2 | `deal-list.test.ts::list returns stage (id+name), valueCents, ownerName, contactName on every row`. |
| 3 | `deal-update-stage.test.ts::PATCH stageId=<new> → deal_stage_history gets +1 row with { fromStageId:<old>, toStageId:<new>, movedByUserId:<caller> }; title-only PATCH adds no history`. |
| 4 | `deal-list.test.ts::deal with valueCents=1_000_000 in stage probability=70 → weightedValueCents="700000"` (string for JSON-safety on BigInt). |

## 6. Definition of Done
**BE:** 3 tables migrated to dev + `crm_test` · 6 default stages auto-seeded per tenant (existing + new) · deal CRUD + stage transition history · weighted forecast math · 5 new test files + 4 ACs green · 216+ existing tests still green · ESLint clean.
**FE:** `/deals` list + `/deals/new` + `/deals/:id` ship · sidebar nav updated · sonner toasts on all mutations · web typecheck clean.
**Ship:** Postman EPIC 7 folder (8 requests) · API+web typecheck clean · PR linked to Jira `7.1 + 7.3`.

## 7. Notes / Decisions
- **`DealStage` as its own per-tenant table, not an enum** — the AC requires configurable probability. Enum-with-static-probability would force a schema change every time a tenant tweaks their pipeline. Separate table is the only honest answer for "configurable per tenant".
- **Default pipeline seeded, not empty** — an empty pipeline means signup → create deal fails (no stages to pick). Seed the standard 6-stage pipeline and let tenants rename/reorder/disable in a future story (7.2+).
- **`contactId` required, `leadId` optional** — the AC says "given a contact, when creating a deal, then deal is linked". Deals DO always need a concrete party. `leadId` is a historical link for pre-conversion deals and gets `SetNull` on lead delete so we don't orphan pipeline.
- **`value_cents BigInt` with `weighted = value * probability / 100n`** — matches invoices convention; keeps money math exact. Probability as Int 0–100 (not Decimal) — fractional percentages have no business value and would complicate the UI stepper.
- **History table is append-only** — no `DELETE /deal-stage-history/:id`. Stage history is the source of truth for future velocity analytics; rewriting it would corrupt the metric. If a user regrets a stage move they can move it back; both rows remain.
- **`status` column redundant but cached** — technically derivable from the latest history row + stage flags. We denormalise it onto the deal row for fast list queries (`WHERE status=OPEN`) — no JOIN + GROUP BY every filter.
- **No kanban board in this PR** — that's Story 7.2. A table is cheaper to ship and still proves all 4 ACs. Kanban lands after we have usable pipeline data to stress the drag-drop UX against.
- **Signup-time seeding AND migration backfill** — belt-and-braces. Signup path handles new tenants; the migration handles the dev tenant and any existing `crm_test` artefacts. Idempotency: the migration uses `INSERT … SELECT` over `tenants` — if re-run (shouldn't happen, migrations are forward-only) it would duplicate; acceptable for P1.
**Title:** Rate Limiting & Basic Security Headers — tighten auth limiters, lock CORS allowlist, verify Helmet
**Description:** Tighten the auth rate-limit to 5/min on the truly sensitive endpoints (login, forgot-password, admin login), centralize the limiter so the duplicated definition across modules collapses, convert single-origin CORS into a comma-separated allowlist, and pin a test that asserts Helmet's headers are present so a future refactor can't silently strip them.
**Acceptance Criteria:**
- Given >5 login attempts/min from same IP, When attempted, Then 429 returned.
- Given a request, When responded, Then security headers are present.

---

## 2. Context Check
- **Already shipped:** Helmet mounted in `app.ts` with `crossOriginResourcePolicy: 'cross-origin'` (relaxed so the SPA can `<img src>` `/uploads/*`). CORS via `cors({ origin: config.corsOrigin })` (single string today). `express-rate-limit` used by `modules/auth/routes.ts` (10/min, IP-keyed, `RATE_LIMITED` envelope, skipped in tests) and `modules/platform/auth/routes.ts` (same, near-duplicate definition).
- **Gaps this story closes:**
  1. **Limit is 10, story says 5** — drop login + forgot-password + admin-login to 5/min. Keep signup at 10/min (different abuse profile — onboarding has higher legitimate burst rate; a tight 5 here annoys real users).
  2. **Limiter definition duplicated across two modules** — extract to `shared/middleware/rateLimits.ts` with two named exports: `loginLimiter` (5/min) and `signupLimiter` (10/min). Both share the `RATE_LIMITED` envelope handler + `isTest` skip + `standardHeaders: 'draft-7'`.
  3. **CORS is single-origin** — convert `CORS_ORIGIN` to a comma-separated allowlist (e.g. `http://localhost:5173,https://app.example.com`). Use `origin: (origin, cb) => …` so requests from outside the list get rejected with `cb(null, false)` (no CORS headers — browser blocks the response). Same-origin / curl / Postman (no `Origin` header) pass through unchanged.
  4. **No header test** — pin Helmet's defaults in `security-headers.test.ts` so a careless `helmet({})` swap can't quietly strip `Content-Security-Policy`, `X-Content-Type-Options`, `Strict-Transport-Security` (in prod), `X-DNS-Prefetch-Control`, etc.
  5. **`X-Powered-By` leak check** — Helmet removes it by default; pin that too.
- **Migrations / Env:** none. `CORS_ORIGIN` becomes a CSV (`http://localhost:5173` still works as a one-element list).
- **Not in scope:** per-tenant rate limiting (P3), DDoS protection (Cloudflare/edge layer), CSP customisation (Helmet's default `default-src 'self'` is correct for an API — the SPA is served separately by Vite). Touching Helmet's CORP policy is out — `/uploads/*` needs cross-origin for the SPA.

## 3. Files to Touch
| Layer | Path |
|---|---|
| API (new) | `apps/api/src/shared/middleware/rateLimits.ts` (extract loginLimiter + signupLimiter) |
| API (modify) | `apps/api/src/shared/config.ts` (parse `CORS_ORIGIN` CSV into `corsOrigins: string[]`) · `apps/api/src/app.ts` (CORS allowlist callback) · `apps/api/src/modules/auth/routes.ts` (use shared limiters) · `apps/api/src/modules/platform/auth/routes.ts` (use `loginLimiter`) |
| Tests | `apps/api/src/shared/middleware/security-headers.test.ts` (Helmet + CORS + powered-by + 429 envelope shape) · update `modules/auth/login.test.ts` rate-limit assertion if it stops at 5 (it currently doesn't run the limit because of `isTest` skip — leave alone, just pin envelope shape via the new dedicated test) |
| Postman | EPIC 6: `Rate-limited login (429)` — fires the same login 6× in a `pre-request` script and asserts the 6th is 429. |

## 4. Implementation Steps
**BE:**
1. **`shared/middleware/rateLimits.ts`** — export two limiters from one file. Both share:
   ```ts
   { windowMs: 60_000, standardHeaders: 'draft-7', legacyHeaders: false,
     skip: () => isTest, handler: (_, res) => res.status(429).json({
       success:false, error:{ code:'RATE_LIMITED', message:'Too many requests. Try again in a minute.' } }) }
   ```
   - `loginLimiter`: `limit: 5` — login + forgot-password + admin login.
   - `signupLimiter`: `limit: 10` — signup + accept-invite + reset-password (still tighter than open routes; matches the "create something" abuse profile).
2. **`config.ts`** — replace `corsOrigin: req('CORS_ORIGIN', ...)` with `corsOrigins: (process.env.CORS_ORIGIN ?? 'http://localhost:5173').split(',').map(s => s.trim()).filter(Boolean)`. Keep `corsOrigin` (singular) deleted — there's only one consumer (app.ts).
3. **`app.ts`** — CORS callback:
   ```ts
   cors({ origin: (origin, cb) => {
     if (!origin) return cb(null, true);             // curl / Postman / same-origin
     if (config.corsOrigins.includes(origin)) return cb(null, true);
     return cb(null, false);                          // disallow → browser blocks
   }, credentials: true })
   ```
4. **`modules/auth/routes.ts`** — replace inline `authLimiter` with `loginLimiter` on login + forgot-password; `signupLimiter` on signup + accept-invite + reset-password.
5. **`modules/platform/auth/routes.ts`** — replace inline `adminAuthLimiter` with `loginLimiter`.
6. **Tests** `security-headers.test.ts` — 5 cases:
   - `GET /health` → response carries `x-content-type-options: nosniff`, `x-frame-options: SAMEORIGIN`, `x-dns-prefetch-control: off`, `cross-origin-resource-policy: cross-origin`.
   - `GET /health` → response does NOT carry `x-powered-by`.
   - `GET /health` from disallowed `Origin: https://evil.example.com` → response carries NO `access-control-allow-origin` header (CORS allowlist works).
   - `GET /health` from allowed `Origin: http://localhost:5173` → `access-control-allow-origin: http://localhost:5173` echoed back.
   - 6× rapid `POST /auth/login` from a single IP — and to test the limit actually fires we must temporarily bypass `isTest` skip via a `vi.spyOn(config, 'env', 'get').mockReturnValue('production')` block. Wrap it in `try { … } finally { restore }`. Assert the 6th request returns 429 with `{ success:false, error:{ code:'RATE_LIMITED' } }`. (Note: requires building a fresh `createApp()` *after* the env mock — limiters cache the `isTest` value at construction.)

## 5. Acceptance Verification
| AC | Proof |
|---|---|
| 1 | `security-headers.test.ts::6× POST /auth/login → 6th returns 429 RATE_LIMITED`. |
| 2 | `security-headers.test.ts::GET /health carries x-content-type-options, x-frame-options, x-dns-prefetch-control, cross-origin-resource-policy; does NOT carry x-powered-by`. |

## 6. Definition of Done
**BE:** `loginLimiter` (5/min) on login + forgot-password + admin login · `signupLimiter` (10/min) on signup + accept-invite + reset-password · CORS allowlist via callback · 5 security-header tests green · 211+ existing tests still green · ESLint + typecheck clean.
**FE:** none.
**Ship:** Postman EPIC 6 + `Rate-limited login (429)` request · PR linked to Jira `6.5`.

## 7. Notes / Decisions
- **5/min on login, 10/min on signup** — the AC asks for 5 on login; bumping signup to match would punish legitimate cohort traffic (a marketing campaign hits the page at burst). Two named limiters is the cleanest expression of "different routes, different abuse profiles".
- **IP-keyed not user-keyed** — `express-rate-limit` defaults to `req.ip` (which honours `trust proxy: 1` already set in app.ts). User-keyed would force a DB lookup before the limit, defeating the point. P3 swap: per-account lockout backed by Redis after N failures (separate concern from request rate).
- **CORS callback over `origin: string | string[]`** — `cors`'s array form sends `Vary: Origin` automatically but echoes the request `Origin` regardless of allowlist when `credentials:true`. The callback is explicit + auditable.
- **Don't customize Helmet's CSP** — for an API the default `default-src 'self'` is fine. Tightening it requires a per-route audit (e.g., `/uploads/*` needs `img-src` permissions if served HTML, which it doesn't here). The SPA is served by Vite/CDN with its own headers in P2+.
- **Test must mock `config.env` to 'production' to actually trip the limiter** — leaving `isTest:true` would let all 6 requests through (intentional skip so unrelated tests don't inherit a 5/min cap). The mock-flip is local to one test, restored in `finally`.
- **Postman test script approach** — Postman's `pm.test` runs only one request at a time; the rate-limit test uses a pre-request script that fires 6 fetches synchronously then asserts on the 6th. Provided as commentary in the request description; manual verification via the dev server is also fine.
**Title:** Structured Logging (Pino) — per-request access log with correlation context
**Description:** Emit one JSON log line per HTTP request carrying `requestId`, `tenantId`, `userId`, `route`, `method`, `status`, `durationMs`. Errors logged from `errorHandler` already carry `requestId` and the full stack (Story 6.x). This story closes the access-log gap and standardises the level-by-env policy.
**Acceptance Criteria:**
- Given any request, When processed, Then a log line includes `requestId, tenantId, userId, route, durationMs`.
- Given an error, When logged, Then the stack trace is included.

---

## 2. Context Check
- **Already shipped:** `shared/logger.ts` — pino with `pino-pretty` in dev, `redact` for `Authorization` / `Cookie` / `password` / `password_hash`, level `info` in prod / `debug` elsewhere. `requestId` middleware (Story 6.1+) attaches `req.requestId` and round-trips `X-Request-Id`. `errorHandler` already logs `{ err, path, requestId }` for 500s — `err` is a real `Error` so pino serializes the stack via its `err` serializer (need to verify and force `pino.stdSerializers.err` if not).
- **Gaps this story closes:**
  1. **No per-request access log** — currently only the dev `pino-pretty` boot lines + 500 errors get logged. Add `shared/middleware/accessLog.ts` that hooks `res.on('finish')` and emits one info line: `{ requestId, method, route, status, durationMs, tenantId?, userId? }`. Mount AFTER routers (so `req.route.path` is populated) but BEFORE `notFoundHandler`/`errorHandler`. Actually `res.on('finish')` fires regardless of mount position once the response is sent — mount order only matters for `req.route.path` lookup, which happens at finish time.
  2. **`tenantId` / `userId` only known after auth** — read from `req.context` (set by `requireAuth`); fall back to `null` for public routes and unauth requests.
  3. **`route` should be the matched template** (`/invoices/:id`, not `/invoices/abc-123`) so logs aggregate cleanly. Use `req.route?.path` when present, else fall back to `req.path` (catches the 404 case).
  4. **Stack-trace serialization** — pino does not auto-serialize an `Error` unless `serializers: { err: pino.stdSerializers.err }` is configured OR the field is named `err`. Our `errorHandler` already passes `{ err, ... }` so the standard serializer fires — but make it explicit in `logger.ts` to lock the contract.
  5. **Health-check noise** — `/health` is hit by uptime monitors; don't pollute logs with it. Skip access log for `/health` only.
- **Migrations / Env:** none. `LOG_LEVEL` env optional (overrides the default).
- **Not in scope:** request-body logging (security/PII risk in P1), WebSocket logging (P3+), shipping logs to a SaaS aggregator (P2+).

## 3. Files to Touch
| Layer | Path |
|---|---|
| API (new) | `apps/api/src/shared/middleware/accessLog.ts` |
| API (modify) | `apps/api/src/shared/logger.ts` (explicit `err` serializer + optional `LOG_LEVEL` env) · `apps/api/src/shared/config.ts` (+ `logLevel`) · `apps/api/src/app.ts` (mount `accessLog` right after `requestId`) |
| Tests | `apps/api/src/shared/middleware/access-log.test.ts` |
| Postman | none — observability concern. |

## 4. Implementation Steps
**BE:**
1. **`config.ts`** — add `logLevel: process.env.LOG_LEVEL ?? (env === 'production' ? 'info' : 'debug')`. Drop the inline ternary in `logger.ts` in favour of the config value (single source of truth).
2. **`logger.ts`** — `pino({ level: config.logLevel, serializers: { err: pino.stdSerializers.err }, redact: {...same...}, transport: ... })`. Explicit `err` serializer guarantees the stack lands on every `logger.error({ err, ... }, 'msg')` call.
3. **`shared/middleware/accessLog.ts`** — `RequestHandler` that:
   - Skips `/health`.
   - Captures `start = process.hrtime.bigint()`.
   - Hooks `res.on('finish')` (fired once the response is sent — fires for normal responses AND error responses, before connection close):
     - `route = req.route?.path ?? req.baseUrl + req.path` (covers child routers + 404). For nested routers we want the full mount-relative template; `req.baseUrl + req.route?.path` is the safest.
     - `tenantId = req.context?.tenantId ?? null` · `userId = req.context?.userId ?? null` · `requestId = req.requestId`.
     - `durationMs = Number((process.hrtime.bigint() - start) / 1_000_000n)` (BigInt-safe).
     - `level = res.statusCode >= 500 ? 'error' : res.statusCode >= 400 ? 'warn' : 'info'` — 4xx is a warn (client did something wrong), 5xx is an error (we did).
     - `logger[level]({ requestId, method, route, status, durationMs, tenantId, userId }, 'request')`.
4. **`app.ts`** — mount `accessLog` immediately after `requestId` (before helmet/cors/json) so it captures every request, including the body-parser error path. (Hooked on `res.on('finish')`, so mount order only affects which requests get hooked — earliest mount = widest coverage.)
5. **Tests** `access-log.test.ts` — use `vi.spyOn(logger, 'info'|'warn'|'error')` and assert the shape:
   - 200 happy path (`GET /health`) → access log SKIPPED (verify spy not called for `/health`).
   - 200 happy path on a real route (`POST /auth/signup` with valid body) → spy called once at `info` with `{ requestId, method:'POST', route:'/signup', status:201, durationMs:expect.any(Number), tenantId:null, userId:null }`.
   - 4xx (`POST /auth/signup` with `{}`) → spy called at `warn` with `status:400`.
   - 5xx (synthetic `/boom`) → spy called at `error` with `status:500`; the `errorHandler`'s separate `logger.error` (with `err` + stack) also fires — verify both, and that the `err` payload includes the stack.
   - Authed request (`GET /auth/me` with a tenant token) → access log carries the right `tenantId` + `userId`.
   - 404 (`GET /no-such-route`) → spy called at `warn`, `status:404`, `route` falls back to the path.

## 5. Acceptance Verification
| AC | Proof |
|---|---|
| 1 | `access-log.test.ts::POST /auth/signup → log line includes { requestId, method, route:'/signup', status:201, durationMs:Number, tenantId, userId }`. Authed test additionally proves `tenantId/userId` get populated. |
| 2 | `access-log.test.ts::synthetic /boom → errorHandler's logger.error call carries { err: <Error with stack>, requestId, path }`; pino's stdSerializers.err includes `stack` on the serialized line. |

## 6. Definition of Done
**BE:** `accessLog` middleware mounted right after `requestId` · `/health` excluded · `tenantId/userId` populated when present · `durationMs` accurate (hrtime-based) · pino `err` serializer wired so stacks always land · 6 access-log tests green · 205+ existing tests still green · ESLint clean.
**FE:** none.
**Ship:** API typecheck clean · PR linked to Jira `6.4`. No Postman changes — observability is verified via logs + tests.

## 7. Notes / Decisions
- **One access log line per request, emitted on `finish` event** — keeps the contract simple and ensures `status` + `durationMs` are accurate. Alternative (log on entry + exit) doubles log volume for no analytic gain. Pino is sync-fast so the perf cost is negligible.
- **Skip `/health` only** — uptime probes hit it 1×/30s. Anything broader (e.g., skip `/uploads/*`) risks losing real signal. Future P3 swap: structured probes via `/livez` / `/readyz` with their own muted logger.
- **4xx → warn, 5xx → error, else info** — matches industry default (Pino, Bunyan, Datadog). Lets ops route alerts on `level >= error` without false positives from 401/422.
- **`req.route?.path` over `req.path`** — `/invoices/:id` not `/invoices/abc-...`. Templated routes aggregate cleanly in any log explorer (Loki, Datadog, CloudWatch). 404 falls back to raw path because no route was matched.
- **`pino.stdSerializers.err` made explicit in logger.ts** — auto-detection works today (field named `err`), but locking it in config means a future rename to `error:` doesn't silently drop the stack.
- **No FE work** — logs are server-side. Browser console errors are captured separately when we wire Sentry-equivalent in P3.
**Title:** API Foundation — Response Envelope + Global Error Handler + Input Validation
**Description:** The single foundational story that establishes how every endpoint shapes responses, surfaces errors, and validates input. Every other API story builds on this. Most of the surface (envelope helpers, AppError, errorHandler, validate middleware) shipped quietly with Story 1.x; this story closes the remaining gaps (route-404, JSON-parse, request-id, UUID-param validation), documents the contract, and adds a dedicated test suite that proves it across every endpoint shape.
**Acceptance Criteria:**
- Given any endpoint, When responding success, Then `{ success: true, data: {...} }` is returned.
- Given an error, When responded, Then `{ success: false, error: { code, message, details } }` is returned.
- Given a thrown `AppError`, When caught by middleware, Then HTTP status + envelope are returned.
- Given an unknown error in production, When caught, Then 500 with safe message; full stack logged with `requestId`.
- Given invalid email in signup, When submitted, Then 400 with `error.details = [{ field: 'email', message: '...' }]`.
- Given missing required fields, When submitted, Then 400 with **all** missing fields listed.

---

## 2. Context Check
- **Already shipped (Story 1.x):** `shared/response.ts` (`ok`/`created` envelope) · `shared/errors.ts` (`AppError` + `Errors` factory) · `shared/middleware/errorHandler.ts` (handles `AppError` + `ZodError` + unknowns; redacts message in prod) · `shared/middleware/validate.ts` (Zod, `body|query|params`) · every existing route uses `validate()` and `asyncHandler()`.
- **Gaps this story closes:**
  1. **Route-404 fallthrough** — unknown paths currently get Express's default HTML 404, not the envelope. Add a tail-mounted `notFoundHandler` returning `{ success:false, error:{ code:"NOT_FOUND", message:"Route not found" } }`.
  2. **Malformed JSON body** — `express.json()` throws a `SyntaxError` with `type: 'entity.parse.failed'` that the current handler renders as 500 in dev (and leaks the message). Special-case it as 400 `INVALID_JSON`.
  3. **Request id + structured logs** — `plan.md §0` calls for `requestId/tenantId/userId` on every log line. Add `shared/middleware/requestId.ts` (uses `X-Request-Id` if present, else `crypto.randomUUID()`), set on `res.setHeader` + `req.requestId`, and include it on the `logger.error` call inside `errorHandler` (already logs `err`+`path` — add `requestId`).
  4. **UUID param validation** — many `:id` routes pass straight to Prisma; a non-UUID string yields `PrismaClientKnownRequestError` that bubbles to the 500 path. Add `uuidParamSchema` + apply via `validate(uuidParamSchema, "params")` on every `:id` / `:invoiceId` / `:leadId` style route. (Catches the AC: "thrown AppError → status + envelope" by giving the right answer instead of a Prisma 500.)
  5. **Foundation test file** — explicitly assert the contract on each shape (success / AppError / Zod / unknown / 404 / JSON / UUID-param) so a future refactor can't quietly regress it.
- **Migrations / Env:** none.
- **Not in scope:** rate limiting (already on auth routes), CORS, Helmet (both already on), per-route schemas (already done per module). This story does NOT touch FE — the `client.ts` interceptor already unwraps the envelope into `data` + typed `ApiClientError`.

## 3. Files to Touch
| Layer | Path |
|---|---|
| API (new) | `apps/api/src/shared/middleware/{requestId,notFoundHandler}.ts` · `apps/api/src/shared/schemas/uuidParam.ts` |
| API (modify) | `apps/api/src/shared/middleware/errorHandler.ts` (handle JSON parse, attach `requestId`) · `apps/api/src/shared/logger.ts` (no-op if already pino) · `apps/api/src/app.ts` (mount `requestId` first; mount `notFoundHandler` just before `errorHandler`) · `apps/api/src/modules/{invoices,leads,contacts,leads/activities}/routes.ts` (add `validate(uuidParamSchema,"params")` on `:id` routes) |
| Tests | `apps/api/src/shared/middleware/api-foundation.test.ts` (one file, all 6 ACs) |
| Postman | EPIC 6: `Health` (200 envelope), `Unknown route` (404 envelope), `Bad JSON` (400 INVALID_JSON), `Bad UUID param` (400 VALIDATION_ERROR with `field: id`) |

## 4. Implementation Steps
**BE:**
1. **`shared/middleware/requestId.ts`** — `req.requestId = req.header('x-request-id') ?? randomUUID(); res.setHeader('x-request-id', req.requestId); next()`. Augment `Request` interface (`requestId: string`). Mount FIRST in `app.ts` (before CORS, before json) so even body-parser errors carry one.
2. **`shared/middleware/notFoundHandler.ts`** — terminal `(req,res) => res.status(404).json({ success:false, error:{ code:"NOT_FOUND", message:"Route not found" } })`. Mount just before `errorHandler`.
3. **`shared/middleware/errorHandler.ts`** — branch BEFORE the AppError check: if `err.type === 'entity.parse.failed'` (Express body-parser SyntaxError) → 400 `INVALID_JSON` envelope. Replace the `logger.error({ err, path })` with `{ err, path, requestId: req.requestId }`. Add `requestId` to the JSON body's `error.requestId` so support can grep logs.
4. **`shared/schemas/uuidParam.ts`** — `export const uuidParamSchema = z.object({ id: z.string().uuid("Invalid id") })`. Variants for `invoiceId`, `leadId` etc. as needed; default exports the generic `id` shape.
5. **`app.ts`** — wire order:
   ```
   requestId → helmet → cors → express.json → /uploads → /health → routers → notFoundHandler → errorHandler
   ```
6. **Per-module `:id` route hardening** — add `validate(uuidParamSchema, "params")` to:
   - `invoices/routes.ts`: `GET /:id`, `PATCH /:id`, `DELETE /:id`, `GET /:id/pdf`, `POST /:id/send`, `POST /:id/cancel`
   - `leads/routes.ts`: `GET /:id`, `PATCH /:id`, `DELETE /:id`
   - `leads/activities/routes.ts`: any `:leadId` / `:activityId`
   - `contacts/routes.ts`: `GET /:id`, `PATCH /:id`, `DELETE /:id`
   - `platform/tenants/routes.ts`: `GET /:id`, `POST /:id/suspend`, `POST /:id/reactivate`
7. **Test file** `api-foundation.test.ts` — 8 tests, hitting `/health`, `/auth/signup`, `/auth/login`, a synthetic 500 endpoint (mounted only inside the test via a tiny helper app), and `/admin/tenants/not-a-uuid`:
   - 200 envelope shape on `GET /health` → `{ success:true, data:{ status:"ok" } }`, `x-request-id` header round-trips.
   - 404 envelope on `GET /no-such-route` → `code:"NOT_FOUND"`.
   - 400 `VALIDATION_ERROR` on `POST /auth/signup` with empty body → `details` lists `name, email, password, orgName` (all 4).
   - 400 `VALIDATION_ERROR` on `POST /auth/signup` with `email:"not-an-email"` → `details` contains `{ field:"email", message: ~/email/i }`.
   - 400 `INVALID_JSON` on `POST /auth/signup` with raw body `{not json` and `Content-Type: application/json`.
   - 400 `VALIDATION_ERROR` on `GET /admin/tenants/not-a-uuid` (admin token seeded in test) → `details` contains `{ field:"id", message: ~/Invalid id/ }`.
   - `AppError → status + envelope`: `POST /admin/tenants/<random uuid>/suspend` (admin token) → 404 envelope `{ code:"NOT_FOUND" }`.
   - Unknown `Error` → 500 envelope: synthetic test-only route throws `new Error("boom")`; assert 500, body has `code:"INTERNAL_ERROR"`, message NOT containing `boom` when `NODE_ENV='production'` (skip this branch in test if NODE_ENV stays "test"; instead assert prod-redaction by setting `config.env='production'` in a try/finally).

## 5. Acceptance Verification
| AC | Proof |
|---|---|
| 1 | `api-foundation.test.ts::GET /health → { success:true, data:{ status:"ok" } }` + every existing module test (195 of them) already asserts `body.success===true` on success. |
| 2 | `api-foundation.test.ts::GET /no-such-route → { success:false, error:{ code, message } }`. |
| 3 | `api-foundation.test.ts::POST /admin/tenants/<uuid>/suspend → 404 envelope` (proves AppError → status+envelope). Existing 409/410/422 tests across the codebase add coverage. |
| 4 | `api-foundation.test.ts::synthetic 500 route → 500 envelope, message="Internal server error" in prod`; logged line includes `requestId`. |
| 5 | `api-foundation.test.ts::signup with email:"not-an-email" → details has { field:"email" }`. |
| 6 | `api-foundation.test.ts::signup with {} → details lists all 4 missing fields`. |

## 6. Definition of Done
**BE:** `requestId` middleware mounted first · `notFoundHandler` mounted last · `errorHandler` handles JSON-parse + attaches `requestId` · `uuidParamSchema` applied to every `:id`-style route across modules · 8-test `api-foundation.test.ts` green · 195+ existing tests still green · ESLint clean.
**FE:** none — existing `client.ts` interceptor already consumes the envelope.
**Ship:** Postman EPIC 6 folder (4 requests proving the contract: health, unknown route, bad JSON, bad UUID) · API typecheck clean · PR linked to Jira `6.1 + 6.2 + 6.3`.

## 7. Notes / Decisions
- **Story is 80% verification of pre-existing infrastructure** — the envelope/handler/validate trio shipped with auth in 1.x because everything depends on them. Treating 6.x as net-new would mean rewriting working code; instead this PR closes the remaining gaps (404, JSON, request-id, UUID-param) and locks the contract behind a dedicated test file so it can't silently regress.
- **`requestId` over `traceparent`** — single-process P1, no distributed tracing yet. The header name is `x-request-id` (de-facto standard, also what most reverse proxies inject). P3+ swap to W3C `traceparent` when RabbitMQ + workers land.
- **UUID param validation done per-route, not as global middleware** — global would force every route to use `:id`, and we already have routes with `:invoiceId`, `:leadId`. Per-route + a shared schema is more flexible and keeps the failure mode local (400 instead of Prisma 500).
- **Prod-redaction proven via `config.env` flip in test, not real NODE_ENV change** — switching NODE_ENV mid-suite would corrupt the dedicated `_test` DB safety guard. Easier and equivalent to `vi.spyOn(config, 'env', 'get').mockReturnValueOnce('production')` for one test.
- **`error.requestId` echoed in the body** — lets a user file a support ticket with the id and lets us grep one log line. Tiny addition, big diagnostic win; skipped in dev would mean two log-correlation paths to maintain.
**Title:** Admin Panel — Login + Tenant List/Detail + Suspend/Reactivate
**Description:** Platform super-admin realm separate from tenant users. Admins log in at `/admin`, see a paginated list of all tenants with plan + user count + last activity, open tenant detail (users, invoice count, lead count), and suspend/reactivate tenants. Ships as one panel — login alone has no user value, suspend needs the list to be useful.
**Acceptance Criteria:**
- Given a platform admin, When logging in at `/admin`, Then they access the admin dashboard.
- Given a tenant user, When hitting `/admin/*`, Then 403 is returned.
- Given 50 tenants, When admin lists, Then a paginated table renders.
- Given a tenant ID, When admin opens detail, Then user list, invoice count, lead count are shown.
- Given a suspended tenant, When any of its users logs in, Then 403 with "account suspended" is returned.
- Given a reactivated tenant, When users log in, Then login succeeds.

---

## 2. Context Check
- **Deps:** 1.2 + 1.4 (Auth + JWT issuance), 2.2 + 2.3 (Tenant model + tenant-scoped User), 1.5 (RBAC pattern reused for `requirePlatformAdmin`), 4.1+ (Invoice counts in detail), 3.x (Lead counts in detail).
- **Migrations:** `add_platform_admin` — `CREATE TABLE platform_admins (id uuid PK, email text UNIQUE, password_hash text, name text NULL, is_active bool DEFAULT true, created_at timestamptz, updated_at timestamptz)`. Tenant already has `suspended_at timestamptz NULL` from `init` migration — `tenant.suspendedAt !== null` means suspended (no schema change needed).
- **Env:** `PLATFORM_ADMIN_BOOTSTRAP_EMAIL` + `PLATFORM_ADMIN_BOOTSTRAP_PASSWORD` (only used on first boot when `platform_admins` is empty — seeds the very first super admin so the panel has someone to log in with).
- **JWT:** add `actor: 'tenant' | 'platform'` claim. Existing `signAccessToken(...)` keeps writing `actor:'tenant'`; new `signAdminAccess(adminId)` writes `actor:'platform'`. Verifier discriminates in middleware.
- **New infra:** `apps/api/src/modules/platform/{auth,tenants}/*` namespace (kept distinct from existing per-tenant `/admin/ping` placeholder under `tenant-scope`). New `requirePlatformAdmin` middleware (rejects 403 PLATFORM_ADMIN_REQUIRED for tenant tokens; 401 for missing/invalid). Suspended-tenant gate added to `auth/service.ts::login` — checks `tenant.suspendedAt` BEFORE password check, returns 403 `ACCOUNT_SUSPENDED`.
- **FE:** Separate axios instance under `features/admin/api/adminClient.ts` (own bearer key + own 401 redirect to `/admin/login`). New Zustand store keyed `crm.admin.auth` (separate from `crm.auth`) so a tenant + platform admin can be logged in side-by-side in different tabs without collision. New `AdminShell` (rose accent — distinct from tenant indigo) + `RequireAdminAuth` route guard.

## 3. Files to Touch
| Layer | Path |
|---|---|
| DB | `packages/db/prisma/schema.prisma` (+ `PlatformAdmin` model; verify `Tenant.suspendedAt`) · `packages/db/prisma/migrations/<ts>_add_platform_admin/migration.sql` (dev + `crm_test`) |
| Shared | `packages/shared-types/src/admin.ts` (new — `AdminLoginInput`, `PlatformAdminMe`, `TenantListItem`, `TenantDetail`, paginated envelope) · re-export from `index.ts` |
| API | `apps/api/src/shared/config.ts` (+ `platformAdminBootstrapEmail`, `platformAdminBootstrapPassword`) · `apps/api/src/shared/auth/jwt.ts` (+ `actor` claim, `signAdminAccess`) · `apps/api/src/shared/auth/{requireAuth,requirePlatformAdmin}.ts` (new middleware) · `apps/api/src/modules/auth/service.ts` (suspended-tenant gate in login) · `apps/api/src/modules/platform/{auth,tenants}/{controller,service,routes,schema}.ts` (new) · `apps/api/src/modules/platform/bootstrap.ts` (new — first-boot seed) · `apps/api/src/server.ts` (mount `/api/admin`, call bootstrap on listen) |
| Tests | `apps/api/src/modules/platform/{platform-auth,platform-tenants-list,platform-tenants-detail,platform-tenants-suspend,suspended-tenant-login}.test.ts` |
| FE | `apps/web/src/features/admin/api/adminClient.ts` · `apps/web/src/features/admin/store/adminAuth.ts` · `apps/web/src/features/admin/api/{useAdminLogin,useAdminMe,useTenants,useTenant,useSuspendTenant,useReactivateTenant}.ts` · `apps/web/src/features/admin/components/{AdminShell,RequireAdminAuth,SuspendTenantDialog,TenantStatusPill}.tsx` · `apps/web/src/features/admin/pages/{AdminLoginPage,TenantsListPage,TenantDetailPage}.tsx` · `apps/web/src/router.tsx` (+ `/admin/*`) |
| Postman | EPIC 5 folder: `Admin login`, `Admin me`, `List tenants`, `Get tenant`, `Suspend tenant`, `Reactivate tenant` |

## 4. Implementation Steps
**BE:**
1. **Migration** `add_platform_admin`: `CREATE TABLE platform_admins (id uuid PK DEFAULT gen_random_uuid(), email text NOT NULL UNIQUE, password_hash text NOT NULL, name text, is_active boolean NOT NULL DEFAULT true, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now())`. Apply to dev + `crm_test`. Add `PlatformAdmin` model to `schema.prisma`. Verify `Tenant.suspendedAt` already exists; if not, add `suspendedAt Boolean @default(false) @map("is_suspended")` and migrate.
2. **shared-types/admin.ts** — Zod: `AdminLoginInputSchema { email, password }`. DTOs: `PlatformAdminMe { id, email, name }`, `TenantListItem { id, name, plan, suspendedAt, userCount, createdAt, lastActivityAt }`, `TenantDetail { …TenantListItem, users: [{ id, email, name, role, isVerified }], invoiceCount, leadCount }`, `PaginatedTenants { items, page, pageSize, total }`.
3. **`shared/auth/jwt.ts`** — extend payload with `actor: 'tenant' | 'platform'`. `signAccessToken({ userId, tenantId, role })` → `actor:'tenant'`. New `signAdminAccess({ adminId })` → `actor:'platform'`. `verifyAccessToken` returns the discriminated union.
4. **`shared/auth/requireAuth.ts`** — for `actor:'platform'` tokens, do NOT load tenant context (no ALS for platform); just attach `req.platformAdmin = { id }`. Keep existing tenant flow untouched.
5. **`shared/auth/requirePlatformAdmin.ts`** (new) — 401 if no token, 403 `PLATFORM_ADMIN_REQUIRED` if token's `actor !== 'platform'`, then load admin row, 403 if `is_active=false`. Attach `req.platformAdmin = { id, email, name }`.
6. **`modules/platform/bootstrap.ts`** (new) — on API boot: if `platform_admins` is empty AND `PLATFORM_ADMIN_BOOTSTRAP_EMAIL`/`_PASSWORD` are set → bcrypt hash the password and insert. Idempotent (no-op on subsequent boots). Logs "platform admin bootstrapped" once.
7. **`modules/platform/auth/*`** — `POST /admin/auth/login` (email + password → bcrypt compare → `signAdminAccess` → `{ token, admin }`); `GET /admin/auth/me` (gated by `requirePlatformAdmin` → returns `PlatformAdminMe`).
8. **`modules/platform/tenants/*`** — all gated by `requirePlatformAdmin`:
   - `GET /admin/tenants?page=1&pageSize=20&q=` → list with `userCount` (subquery `COUNT(users WHERE tenant_id=...)`), `lastActivityAt` (`MAX(GREATEST(invoices.updated_at, leads.updated_at))` — `null` if no activity), `total`. Default `pageSize=20`, max `100`.
   - `GET /admin/tenants/:id` → tenant + users (id/email/name/role/isVerified) + `invoiceCount` + `leadCount`. 404 if not found.
   - `POST /admin/tenants/:id/suspend` → `update tenant set suspendedAt=true`. Returns updated tenant. 409 if already suspended.
   - `POST /admin/tenants/:id/reactivate` → `update tenant set suspendedAt=false`. Returns updated tenant. 409 if not suspended.
9. **`modules/auth/service.ts::login`** — after loading user/tenant: if `tenant.suspendedAt` → throw `AppError('ACCOUNT_SUSPENDED', 403, 'Your account has been suspended. Contact support.')`. Place BEFORE `isVerified` check.
10. **`server.ts`** — mount `/api/admin` router. Call `bootstrapPlatformAdmin()` after listen.
11. **Tests** (5 files):
   - `platform-auth.test.ts`: bootstrap admin → wrong password → 401; right password → 200 + token with `actor:'platform'`; `GET /admin/auth/me` with that token → admin payload; same with tenant token → 403 `PLATFORM_ADMIN_REQUIRED`.
   - `platform-tenants-list.test.ts`: seed 3 tenants → admin lists → all 3 returned with `userCount` + `total=3`; `pageSize=2&page=1` → 2 items; `q=acme` → filtered.
   - `platform-tenants-detail.test.ts`: seed tenant + 2 users + 3 invoices + 2 leads → detail returns `userCount=2, invoiceCount=3, leadCount=2`, users array has the right rows; cross-realm tenant token → 403.
   - `platform-tenants-suspend.test.ts`: suspend → tenant.suspendedAt=true; suspend again → 409 ALREADY_SUSPENDED; reactivate → false; reactivate again → 409 NOT_SUSPENDED.
   - `suspended-tenant-login.test.ts`: suspend tenant → tenant user POST `/auth/login` → 403 `ACCOUNT_SUSPENDED`; reactivate → login succeeds.

**FE:**
1. **`features/admin/api/adminClient.ts`** — separate axios instance with `Authorization` from `crm.admin.auth` localStorage key + 401 interceptor that redirects to `/admin/login`. Mirrors the tenant `client.ts` pattern but isolated.
2. **`features/admin/store/adminAuth.ts`** — Zustand store, keyed `crm.admin.auth`. `{ token, admin, login(token, admin), logout() }`. Persists to localStorage.
3. **`features/admin/api/*` hooks** — `useAdminLogin`, `useAdminMe`, `useTenants(page,pageSize,q)`, `useTenant(id)`, `useSuspendTenant`, `useReactivateTenant`.
4. **`features/admin/components/AdminShell.tsx`** — sidebar + topbar with rose accent (matches "shipping danger zone" feel — distinct from tenant indigo). Sidebar: Tenants. Topbar: admin email + logout.
5. **`features/admin/components/RequireAdminAuth.tsx`** — redirects to `/admin/login` if no token; otherwise calls `useAdminMe` once to validate.
6. **`features/admin/components/SuspendTenantDialog.tsx`** — typed-confirm "type suspend" dialog (rose primary). Shows tenant name + user count + last activity in body.
7. **`features/admin/components/TenantStatusPill.tsx`** — green "Active" or rose "Suspended".
8. **`features/admin/pages/AdminLoginPage.tsx`** — reuses tenant `AuthLayout` with rose accent override on the brand panel ("Platform Admin" headline). Email + password form, sonner toast on error.
9. **`features/admin/pages/TenantsListPage.tsx`** — server-paginated table: name | plan | users | last activity | status | row-click → detail. Search input top-right (debounced 300ms). Skeleton on first load; empty state "No tenants yet."
10. **`features/admin/pages/TenantDetailPage.tsx`** — eyebrow → tenant name + status pill; meta strip (created, last activity, plan); 3-up stat cards (users, invoices, leads); users table; Suspend / Reactivate button top-right (opens dialog).
11. **`router.tsx`** — `/admin/login` (public) + `/admin/*` wrapped in `RequireAdminAuth` + `AdminShell`: `/admin` → redirect to `/admin/tenants`, `/admin/tenants`, `/admin/tenants/:id`.

## 5. Acceptance Verification
| AC | Proof |
|---|---|
| 1 | `platform-auth.test.ts::login → 200 + token; me → admin payload`. Manual: `/admin/login` redirects to `/admin/tenants`. |
| 2 | `platform-auth.test.ts::tenant token on /admin/auth/me → 403 PLATFORM_ADMIN_REQUIRED`. |
| 3 | `platform-tenants-list.test.ts::pageSize=2 → 2 items, total=3`. Manual: 50-tenant seed in dev shows pagination. |
| 4 | `platform-tenants-detail.test.ts::detail returns userCount/invoiceCount/leadCount + users array`. |
| 5 | `suspended-tenant-login.test.ts::suspended tenant login → 403 ACCOUNT_SUSPENDED`. |
| 6 | `suspended-tenant-login.test.ts::reactivate → login succeeds`. |

## 6. Definition of Done
**BE:** `platform_admins` table + `PlatformAdmin` model migrated to dev + `crm_test` · JWT `actor` claim shipped + `requirePlatformAdmin` middleware · platform/auth + platform/tenants modules ship · suspended-tenant login gate in place · bootstrap seed runs on first boot · all 5 new test files + 6 ACs green · 173+ existing tests still green · ESLint clean.
**FE:** `/admin/login` + `/admin/tenants` + `/admin/tenants/:id` ship · separate auth store doesn't collide with tenant auth · suspend/reactivate dialogs work · web typecheck clean.
**Ship:** Postman EPIC 5 folder (6 requests) · API+web typecheck clean · PR linked to Jira `5.1 + 5.2 + 5.3`.

## 7. Notes / Decisions
- **Separate `PlatformAdmin` model over `User.isPlatformAdmin` flag** — admins don't belong to a tenant, don't have RBAC roles, and shouldn't be reachable via tenant-scoped queries. A flag would force every tenant query to filter `isPlatformAdmin=false`, leak admins into the User table, and complicate the User schema. Separate model = clean realm.
- **JWT `actor` claim discriminates the realm** — same secret + same `Authorization: Bearer` header across both panels, but middleware refuses to mix them. Future P3+ multi-replica swap stays trivial.
- **Suspension blocks login only, not in-flight requests** — explicit choice. If we forced 403 on every authenticated request, we'd need to invalidate live sessions which means a token revocation list (not in P1). Token expires in 1h → suspended user is locked out within an hour. Acceptable for P1; revisit when payment-default suspensions land in P3.
- **`lastActivityAt` is `MAX(invoices.updated_at, leads.updated_at)`** — cheap and good enough. P3 can switch to a denormalized `tenants.last_activity_at` updated by domain events.
- **No "create platform admin" UI in P1** — bootstrap env handles the very first one. Adding more admins is a manual SQL exercise until we ship `/admin/admins` (out of scope for 5.x).
