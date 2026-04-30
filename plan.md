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

**Jira ID:** `14.1` · **Epic:** Analytics Dashboard (Phase 3) · **Priority / Points:** `P0 | 8`
**Title:** Sales KPIs (MRR, Pipeline Value, Won/Lost)
**Description:** Dashboard cards showing key metrics scoped to tenant.
**Acceptance Criteria:**
- AC1 — Given tenant data, When the dashboard is loaded, Then MRR, pipeline $, won deals (this month), lost deals are shown.
- AC2 — Given a date range filter, When applied, Then numbers are recalculated.

---

## 2. Context Check

### 2.1 What exists going in.
- **`Deal` table** has `valueCents` (BigInt), `currency`, `status` (`OPEN | WON | LOST` denormalized at the moment of stage transition), `actualCloseDate` (Date), `expectedCloseDate`, `deletedAt` (soft delete from Story 10.2).
- **`Invoice` table** has `totalCents`, `status` (`DRAFT | SENT | PAID | CANCELLED | OVERDUE`), `issueDate`, `dueDate`, `currency`. Payments live in their own `Payment` table with `paidAt`, `amountCents`, `status` (`SUCCEEDED | REFUNDED`).
- **No subscription / recurring billing model.** No `Invoice.subscriptionId`, no `RecurringPlan`, no `billingInterval` column anywhere. The product invoices each engagement as a one-off issuance. **This means classical MRR ("the sum of contractual recurring monthly revenue") is not derivable from the schema.** See §2.3 for the pragmatic substitute.
- **`/dashboard` page exists** as a placeholder (`apps/web/src/features/dashboard/pages/DashboardPage.tsx`) — quick-actions + an empty-state card. No KPI cards yet, no charts.
- **Tenant scoping** is automatic for Deal + Invoice + Payment via the Prisma `$extends` extension (Story 10.x). Aggregations under `prisma()` auto-filter by tenant; no manual `where: { tenantId }` needed (and adding it would still be safe, just redundant).
- **Soft deletes** auto-filter via the same extension on `Lead`, `Contact`, `Deal`. Aggregates pick up only live rows.
- **No date-range picker primitive** exists in the codebase; the closest pattern is the `from`/`to` filter on the audit log (server-side `Date` query params parsed in the controller).

### 2.2 Why one endpoint, one query-string, one card grid.
- The four numbers are cheap individually (each is one COUNT or SUM with a few indexed predicates) but **share the same date range and the same tenant** — round-tripping four endpoints would multiply auth + scoping overhead 4×. One endpoint returns one envelope.
- Server-side filtering (not "fetch all rows + sum on the client") is the only sensible shape; even at 50k deals/invoices, an indexed aggregate is microseconds while shipping the rows is hundreds of KB.
- The card grid layout (4 cards × 2 rows on desktop, 2×2 on tablet, 1×4 stacked on mobile) is the standard CRM dashboard shape (HubSpot / Pipedrive). Each card is a single number + label + tooltip-explainer.

### 2.3 The MRR question — design call.
- **Pragmatic substitute: "Recurring Revenue (proxy)"** = sum of `Invoice.totalCents` for invoices with `status='PAID'` whose `issueDate` falls in the **trailing 30 days from today**. Independent of the user's date filter (it's a snapshot, not a windowed metric). This is the standard "what's coming in the door per month" eyeball metric for service-business CRMs that haven't modeled subscriptions.
- **Tooltip is mandatory.** Card hover shows: "Trailing 30-day paid invoice revenue. Subscription billing isn't modeled in this build — true MRR will land when recurring invoices ship."
- **Why not "this calendar month"?** Trailing-30 is a steadier line than "this month" (which goes to zero on the 1st). Linear / Stripe Billing both default to trailing-30 in their first dashboard tile.
- **Date-filter behavior for MRR.** When the user changes the date range, **MRR does not change** (it's always trailing-30 from today). The other three cards do change. The filter UI shows a dot or label clarifying "(MRR is always trailing-30)" so the user isn't confused. Trade-off: violates the "one filter rules them all" gestalt slightly, in exchange for a saner metric.
- **Future story note** (§7): when subscriptions / recurring billing land, the MRR card switches to the real calculation. The card shape and endpoint contract stay; only the SQL underneath changes.

### 2.4 Pipeline Value — current snapshot, not windowed.
- **`pipelineValueCents` = SUM(`valueCents`) WHERE `status='OPEN'` AND `deletedAt IS NULL`.** All currencies summed naively in cents — see §2.7 for currency caveat.
- **No date filter applied** on pipeline. "Pipeline" is by definition the *current open book*; windowing it means "open as of date X" which requires a stage-history time-travel query. Future story.
- **Tooltip:** "Total value of all open deals (status = Open). Closed-won and closed-lost deals are excluded."

### 2.5 Won / Lost — windowed by `actualCloseDate`.
- **`wonCount` + `wonValueCents`** = count + SUM(`valueCents`) WHERE `status='WON'` AND `actualCloseDate >= from` AND `actualCloseDate < to+1day` AND `deletedAt IS NULL`.
- **`lostCount` + `lostValueCents`** = same with `status='LOST'`.
- **Default window:** start of the current month (in IST) → today (inclusive). The Jira AC names "won deals (this month)" verbatim.
- **Why `actualCloseDate` and not `updatedAt`:** `actualCloseDate` is set when the deal moves to a Won/Lost stage. It's the canonical "when did this deal close" — `updatedAt` bumps on any field edit (note tweak, owner reassign).

### 2.6 Date-range picker — minimal MVP.
- **Three preset buttons** + a **custom range** popover.
  - **Today** (single day)
  - **This month** (default — start of month → today)
  - **Last 30 days** (today − 29 → today)
  - **Custom** → two date inputs
- **Server contract:** `?from=YYYY-MM-DD&to=YYYY-MM-DD` (ISO date strings, IST-anchored at midnight). Server interprets `to` as inclusive end-of-day in IST.
- **Storage:** picker state lives in the `DashboardPage` component (local `useState`) — no URL-sync this story; if the user reloads the page they get the default window. URL-sync is a polish story.
- **Validation:** `from <= to`, `to <= today`, max 365 day span. Reject 422 otherwise.

### 2.7 Currencies — naive sum, document the gotcha.
- The schema allows per-deal / per-invoice currency (default INR but free-form). Summing across currencies in cents is wrong if any tenant uses mixed-currency deals.
- **In practice** (this user base — Indian freelancers/SMBs), >99% of deals are INR. This MVP **sums naively in cents and labels the cards `₹`**. We add a `mixedCurrencies: boolean` flag on the response — when true, the card title prepends a small "?" tooltip: "This tenant has deals in multiple currencies. Numbers shown are summed naively in cents — multi-currency normalization will land in a future story."
- **Future story:** FX rates + per-currency breakout cards. Not in this 8 SP.

### 2.8 The endpoint shape.
- `GET /analytics/sales-kpis?from=YYYY-MM-DD&to=YYYY-MM-DD`
- Response (under the standard `data` envelope):
  ```ts
  {
    range: { from: string; to: string };       // echoed back, IST midnight-anchored ISO
    currency: string;                          // tenant's primary currency (mode of OPEN deals; defaults "INR")
    mixedCurrencies: boolean;
    mrr: {
      // Always trailing-30 — independent of `from`/`to`. Echoed window for clarity.
      window: { from: string; to: string };
      revenueCents: string;                    // BigInt → string
      paidInvoiceCount: number;
    };
    pipelineValue: {
      openDealCount: number;
      valueCents: string;                      // BigInt → string
    };
    won: {
      dealCount: number;
      valueCents: string;
    };
    lost: {
      dealCount: number;
      valueCents: string;
    };
  }
  ```
- **One service function** computing all four metrics, parallelizing via `Promise.all` where safe.

### 2.9 Performance + indexes.
- Existing indexes cover the new aggregates:
  - `Deal @@index([tenantId, status, stageId])` → covers OPEN-by-tenant + WON/LOST-by-tenant scans.
  - `Deal @@index([tenantId, deletedAt])` → soft-delete filter is index-friendly.
  - `Invoice @@index([tenantId, status, issueDate])` (existing) → covers the trailing-30 PAID query.
  - **New composite suggested:** `Deal @@index([tenantId, status, actualCloseDate])` for the won/lost-by-window query. Add it in this story's migration.
- **No materialized views, no caching layer.** Even on a 50k-deal tenant, these aggregates run in <50ms. Revisit when a real customer's data shows otherwise.

### 2.10 Tenant scoping — defense in depth.
- The `prisma()` extension auto-filters Deal + Invoice by tenant. **Even so**, the service explicitly passes `where: { tenantId: ctx.tenantId, ... }` so cross-tenant leakage requires both a query bug AND an extension bug (defense in depth).
- The handler runs through `requireTenant` middleware (existing).
- Test (§4) seeds two tenants with overlapping data and asserts zero leakage.

### 2.11 Out of scope.
- **True MRR / ARR / churn.** No subscription model exists.
- **Charts / sparklines / trend lines.** Cards only this story.
- **Per-owner / per-stage / per-source breakdowns.** Cards aggregate at the tenant level.
- **Conversion funnel** (lead → contact → deal → invoice → paid). Future analytics story.
- **CSV / Excel export of the KPIs.** Future polish.
- **WebSocket push of KPI updates.** Cards refresh on filter change + a 60s refetch interval — that's enough.
- **Cached / materialized aggregates.** Live aggregation is fast enough at the data scales we have.
- **Comparison to previous period** ("won deals: 12 ▲ +30% vs last month"). Future polish — needs another query.
- **Currency normalization (FX)** — naive sum + flag this story.
- **Permission gating beyond auth.** All authenticated tenant users see the dashboard. Per-role gating (e.g., MEMBER can't see won/lost values) is a future ACL story.
- **URL-sync of the date filter.** Component state only this story.

## 3. Files to Touch
| Layer | Path |
|---|---|
| DB | `packages/db/prisma/schema.prisma` (+ optional `Deal @@index([tenantId, status, actualCloseDate])` for the won/lost-by-window query) · `packages/db/prisma/migrations/<ts>_deal_close_date_index/migration.sql` |
| Shared types | `packages/shared-types/src/analytics.ts` (NEW — `SalesKpisResponse` + `SalesKpisQuery` + `KpiRange`) · `packages/shared-types/src/index.ts` (re-export) |
| API (new) | `apps/api/src/modules/analytics/service.ts` · `apps/api/src/modules/analytics/controller.ts` · `apps/api/src/modules/analytics/routes.ts` · `apps/api/src/modules/analytics/schema.ts` (Zod for the query) |
| API (modify) | `apps/api/src/app.ts` (mount the router under `/analytics`) |
| API tests | `apps/api/src/modules/analytics/sales-kpis.test.ts` (~6 cases — see §4) |
| FE (new) | `apps/web/src/features/dashboard/api/useSalesKpis.ts` (`useQuery(['analytics','sales-kpis', range])`) · `apps/web/src/features/dashboard/components/KpiCard.tsx` (label + big number + secondary line + tooltip) · `apps/web/src/features/dashboard/components/SalesKpiGrid.tsx` (grid of 4 cards + skeleton + error state) · `apps/web/src/features/dashboard/components/DateRangePicker.tsx` (preset buttons + custom popover) · `apps/web/src/features/dashboard/utils/formatMoney.ts` (BigInt cents → ₹/locale string) |
| FE (modify) | `apps/web/src/features/dashboard/pages/DashboardPage.tsx` (replace the empty-state card with `<DateRangePicker>` + `<SalesKpiGrid>`) |
| Postman | New "Analytics" folder — `GET Sales KPIs` with example query params |
| Docs | `user_manual.html` — new section "Sales KPIs (dashboard)" describing the four cards + tooltip on the MRR caveat |

## 4. Implementation Steps

### 4.1 DB
1. **Schema** — add the new compound index on `Deal`:
   ```prisma
   @@index([tenantId, status, actualCloseDate])
   ```
2. **Migration** `<ts>_deal_close_date_index` — single `CREATE INDEX` statement; non-blocking (`CONCURRENTLY` not needed at our scale but doesn't hurt to add).
3. `prisma generate` + apply to dev + test DBs.

### 4.2 Shared types (`packages/shared-types/src/analytics.ts`)
```ts
export interface KpiRange { from: string; to: string; }   // YYYY-MM-DD

export interface SalesKpisQuery {
  from?: string;  // default: start of current month (IST)
  to?: string;    // default: today (IST)
}

export interface SalesKpisResponse {
  range: KpiRange;
  currency: string;
  mixedCurrencies: boolean;
  mrr: {
    window: KpiRange;
    revenueCents: string;
    paidInvoiceCount: number;
  };
  pipelineValue: {
    openDealCount: number;
    valueCents: string;
  };
  won: { dealCount: number; valueCents: string; };
  lost: { dealCount: number; valueCents: string; };
}
```

### 4.3 BE — service (`modules/analytics/service.ts`)
1. **`getSalesKpis(ctx, { from, to })`** signature.
2. Compute the IST-midnight range:
   ```ts
   const istMidnight = (yyyyMmDd: string) =>
     new Date(`${yyyyMmDd}T00:00:00.000+05:30`);
   const fromAt = istMidnight(from);
   // `to` is inclusive end-of-day → exclusive next-day midnight.
   const toExclusive = new Date(istMidnight(to).getTime() + 24 * 3600_000);
   ```
3. **Run all 4 aggregates in `Promise.all`:**
   - `prisma().deal.aggregate({ where: { status: 'OPEN' }, _sum: { valueCents: true }, _count: true })` → pipelineValue.
   - `prisma().deal.aggregate({ where: { status: 'WON', actualCloseDate: { gte: fromAt, lt: toExclusive } }, _sum, _count })` → won.
   - Same for `LOST`.
   - **MRR (always trailing-30):**
     ```ts
     const mrrTo = new Date();
     const mrrFrom = new Date(mrrTo.getTime() - 30 * 24 * 3600_000);
     prisma().invoice.aggregate({
       where: { status: 'PAID', issueDate: { gte: mrrFrom, lt: mrrTo } },
       _sum: { totalCents: true },
       _count: true,
     });
     ```
4. **Tenant primary currency:** `prisma().deal.groupBy({ by: ['currency'], where: { status: 'OPEN' }, _count: true })`. Pick the highest-count row; if multiple currencies present → `mixedCurrencies: true`. If none → "INR".
5. **BigInt → string** on the way out (every `valueCents` / `revenueCents` field).

### 4.4 BE — schema + controller + routes
1. **`schema.ts`** — Zod for the query:
   ```ts
   export const salesKpisQuerySchema = z.object({
     from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
     to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
   }).superRefine((q, ctx) => {
     if (q.from && q.to && q.from > q.to)
       ctx.addIssue({ path: ['from'], message: 'from must be <= to', code: 'custom' });
     // 365-day max span (computed in service).
   });
   ```
2. **`controller.ts`** — `getSalesKpis(req, res)` — apply defaults if missing (start of current month / today in IST), call service, `ok(res, dto)`.
3. **`routes.ts`** — `GET /sales-kpis` mounted under `analyticsRouter`. Wrap with `requireTenant` middleware.
4. **`app.ts`** — `app.use('/analytics', analyticsRouter)`.

### 4.5 BE tests (`sales-kpis.test.ts`, ~6 cases)
1. **Empty tenant** → all numbers are 0 / null currency = "INR".
2. **Pipeline math**: seed 3 OPEN deals (₹100 + ₹200 + ₹50), 1 WON, 1 LOST → `pipelineValue.openDealCount = 3` and `pipelineValue.valueCents = "35000"` (in paise).
3. **Won/lost in window**: seed 2 WON deals — one with `actualCloseDate` inside the range, one outside → response counts only the inside one.
4. **MRR ignores user-filter range**: seed a paid invoice 25 days ago + another 60 days ago. Pass `from=today, to=today`. Expect MRR includes only the 25-day-old invoice (trailing-30 from today, not the user's filter window).
5. **Cross-tenant isolation**: seed tenant A with one WON deal, tenant B with another WON deal. Tenant A's response shows count=1, value matches its own deal (not tenant B's).
6. **Mixed currencies flag**: seed tenant with one INR + one USD OPEN deal → `mixedCurrencies: true`.

### 4.6 FE — money formatter (`utils/formatMoney.ts`)
```ts
export function formatMoneyCents(cents: string | number, currency = "INR"): string {
  const rupees = Number(BigInt(cents)) / 100;
  return rupees.toLocaleString("en-IN", {
    style: "currency",
    currency,
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  });
}
```
For numbers >100k, format with `1.2 L` / `1.2 Cr` shorthand if the card width is tight (responsive helper). MVP: just locale string with no fraction digits.

### 4.7 FE — `useSalesKpis` hook
- `useQuery({ queryKey: ['analytics','sales-kpis', range], queryFn: () => api.get(...), refetchInterval: 60_000, staleTime: 30_000 })`.
- 60s refetch is enough for "live-ish" tile updates without hammering the API.

### 4.8 FE — `KpiCard.tsx`
- Props: `{ label: string; value: string; secondary?: string; tooltip?: string; tone?: 'brand' | 'emerald' | 'rose' }`.
- Card body: eyebrow label (text-xs uppercase) + huge number (text-3xl font-semibold tabular-nums) + small secondary line (e.g., "12 deals") + a tiny info-icon that opens a Radix tooltip with the explainer.
- Tones: pipeline = brand, won = emerald, lost = rose, MRR = brand (with the explainer tooltip).

### 4.9 FE — `DateRangePicker.tsx`
- Three preset chips (Today / This month / Last 30 days) + Custom button.
- Custom opens a small popover with two `<input type="date">`s.
- Emits `{ from, to }` (YYYY-MM-DD strings) via `onChange`.
- Default selection: "This month".

### 4.10 FE — `SalesKpiGrid.tsx` + `DashboardPage.tsx`
- Grid: `grid-cols-1 sm:grid-cols-2 lg:grid-cols-4`.
- Pulls `data` + `isLoading` + `isError` from `useSalesKpis(range)`.
- Loading: 4 skeleton cards.
- Error: one card spanning the grid with "Couldn't load KPIs · Retry" button (calls `refetch`).
- DashboardPage wires `<DateRangePicker>` above the grid + replaces the empty-state card with `<SalesKpiGrid>`.

### 4.11 Docs (`user_manual.html`)
- New section "Sales KPIs (dashboard)" with: what each card means; the MRR caveat; the date-range picker; "data refreshes every 60 seconds".

## 5. Acceptance Verification
| AC | Proof |
|---|---|
| 1 — Dashboard loads with all 4 KPIs | `sales-kpis.test.ts → "empty tenant" + "pipeline math"`. Manual: log in, go to /dashboard → 4 cards appear with current-month numbers. |
| 2 — Date range filter recalculates | `sales-kpis.test.ts → "won/lost in window"`. Manual: change filter to "Last 30 days" → won/lost numbers update; MRR card stays the same (trailing-30 by design). |

## 6. Definition of Done
**DB:** new compound index applied to dev + test.
**BE:** `/analytics/sales-kpis` endpoint live · tenant-scoped + soft-delete-aware aggregations · 6 new tests + existing chat/notification/payment tests still green · ESLint + typecheck clean.
**FE:** dashboard page replaces the empty card with the KPI grid · `<DateRangePicker>` controls the range · 60s refetch · sonner-style error toast on retry · web typecheck clean.
**Ship:** Postman entry · `user_manual.html` updated · PR linked to Jira `14.1` with the MRR-proxy note named in §7.

## 7. Notes / Decisions
- **MRR is a proxy.** The schema doesn't model subscriptions, so "MRR" here means "trailing-30-day paid-invoice revenue". Tooltip says so. When recurring billing lands as a real feature, the SQL behind this card switches; the contract / shape stays.
- **MRR doesn't honor the user's date filter.** Trailing-30 is a snapshot, not a windowed metric. The label-line under the MRR card says "(trailing 30 days)" so users aren't confused.
- **Pipeline is "current snapshot", not windowed.** Deal stage history could time-travel pipeline value, but that's a separate analytics story.
- **Won/Lost windowed by `actualCloseDate`, not `updatedAt`.** Editing a won deal's note shouldn't reshuffle the dashboard.
- **Naive cross-currency sum + a flag.** 99% of this user base is INR-only; FX normalization is a future story. Until then, mixed-currency tenants see a tooltip warning that numbers are summed in cents.
- **One endpoint, four metrics.** Round-tripping four endpoints would multiply auth + scoping overhead; one indexed query per metric runs under 50ms even on 50k-deal tenants.
- **No URL-sync of the filter.** Component-state only. URL-sync is polish; not required for AC.
- **No comparison-to-previous-period.** "Won 12 ▲ +30% vs last month" is future polish; needs another query and would double the wire payload.
- **No charts / sparklines.** Cards only this story. The dashboard's chart layer is its own multi-day story (lead funnel, deal-velocity heatmap, etc.).
- **No caching / materialized aggregates.** Live SUMs are sub-50ms at our data scales. Revisit if real customer data shows hot spots.
- **No per-role gating.** All authenticated tenant users see the cards. If product asks to hide won-revenue from MEMBERs, that's a future ACL pass.
- **No exports.** CSV / Excel of the KPIs is a follow-up.
- **Server timezone is IST.** Date inputs are date-only strings; the API anchors at IST midnight (consistent with invoice issueDate semantics).
- **Soft deletes auto-excluded.** The Prisma extension's `WHERE deletedAt IS NULL` filter applies; no manual filter needed in the service.
- **Defense in depth on tenant scoping.** Service explicitly passes `tenantId` even though the extension would inject it; cross-tenant leakage now requires two bugs aligning.
- **Future MRR upgrade plan.** When `Subscription` / `RecurringPlan` lands, MRR = SUM(active subscription monthly value). Card / endpoint shape unchanged; the SQL underneath flips. Tooltip text is the only FE change.
