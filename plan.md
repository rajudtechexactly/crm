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

**Jira ID:** `7.4` · **Epic:** CRM — Deals Pipeline · **Priority / Points:** `P1 | 5`
**Title:** Convert Deal → Invoice — one-click prefill from a WON deal
**Description:** A "Create Invoice" CTA on the deal detail page (visible only when `status='WON'`) that calls a new `POST /deals/:id/convert-to-invoice` endpoint. The endpoint creates a `DRAFT` invoice atomically, prefilled with the deal's contact (as `customerSnapshot`) and a single line item carrying the deal title + value + a default 18% GST rate. The FE then navigates to the existing `/invoices/:id` edit page where the user can adjust line items, dates, GSTIN, and send.
**Acceptance Criteria:**
- Given a `WON` deal, When user clicks "Create Invoice", Then a draft invoice opens prefilled.

---

## 2. Context Check
- **Deps:** 7.1+7.3 (Deal CRUD + WON status + actualCloseDate), 4.1+4.3 (Invoice CRUD + DRAFT status + tenant-scoped numbering), 4.2 (GST split — needs a tenant GSTIN to derive the state code).
- **No new model or migration.** The Deal and Invoice tables already exist; this story just wires a new service method that reads from the first and writes to the second.
- **No back-link column.** Deliberately NOT adding `invoice_id` on Deal or `deal_id` on Invoice. Reasons in §7. P3+ can add a `deal_invoices` join when milestone billing lands (one deal → many invoices).
- **Money math:** the deal's `valueCents` becomes the line item's **`unitPriceCents`** (i.e. PRE-tax). Default `taxRatePercent = 18` (the standard GST rate for Indian B2B services). Resulting invoice total = deal value × 1.18 by default. The user can edit before sending — this is industry-standard convert-to-quote behaviour (HubSpot / Pipedrive both do it this way). §7 covers the alternative we considered.
- **Defaults:** `issueDate = today (UTC midnight)`, `dueDate = today + 30 days`, `currency = deal.currency`, `quantity = 1`. `customerSnapshot.address` and `.gstin` are LEFT EMPTY — the Contact model doesn't carry them today (Story 3.3 scope), and the user filling them in on the invoice form is the right place for that data.
- **Idempotency:** none — clicking "Create Invoice" twice creates two drafts. Acceptable for P1; the UI shows a toast on success and the user is in control. Adding a once-only guard would require either a denormalised `last_converted_invoice_id` column or a uniqueness constraint, both of which are wrong before milestone billing exists.
- **RBAC:** match the existing `POST /invoices` policy — any authenticated user (no requireRole gate). Sales reps and admins both convert.
- **FE:** add a "Create Invoice" button to `DealFormPage` (edit mode) — only visible when `deal.status === 'WON'`. On click → POST → toast → navigate to `/invoices/<newId>`.

## 3. Files to Touch
| Layer | Path |
|---|---|
| Shared | `packages/shared-types/src/deal.ts` (+ `DealConvertToInvoiceResponse = { invoiceId: string }`) — re-exports already in place |
| API (modify) | `apps/api/src/modules/deals/{service,controller,routes}.ts` (+ `convertToInvoice` method, `POST /:id/convert-to-invoice` route) |
| Tests | `apps/api/src/modules/deals/deal-convert-to-invoice.test.ts` |
| FE (new hook) | `apps/web/src/features/deals/api/useConvertDealToInvoice.ts` |
| FE (modify) | `apps/web/src/features/deals/pages/DealFormPage.tsx` (+ "Create Invoice" button — gated on `deal.status === 'WON'`) |
| Postman | EPIC 7: `Convert WON deal → invoice` |

## 4. Implementation Steps
**BE:**
1. **`shared-types/deal.ts`** — add `export type DealConvertToInvoiceResponse = { invoiceId: string };`. Tiny payload — the FE just needs the id to navigate.
2. **`deals/service.ts::convertToInvoice(ctx, id)`**:
   - Load the deal (scoped — 404 on cross-tenant). Include `contact` (name, email).
   - If `deal.status !== 'WON'` → throw `AppError('DEAL_NOT_WON', 409, 'Only WON deals can be converted to invoices')`.
   - Build the invoice create payload:
     - `customerSnapshot = { name: contact.name, ...(contact.email ? { email: contact.email } : {}) }` — leave `address`/`gstin` undefined; user fills on the form.
     - `issueDate = today.toISOString().slice(0,10)`.
     - `dueDate = (today + 30 days).toISOString().slice(0,10)`.
     - `currency = deal.currency`.
     - `notes = "Created from deal: <title>"` — gives the user a breadcrumb in the invoice detail.
     - `lines = [{ description: deal.title, quantity: '1', unitPriceCents: Number(deal.valueCents), taxRatePercent: 18 }]`.
   - Delegate to the existing `invoiceService.create(ctx, payload)` — that's the proven path (numbering, GST split, audit log, customerSnapshot freeze). Keeps the convert flow honest with the rest of invoice creation.
   - Return `{ invoiceId: created.id }`.
3. **`deals/controller.ts::convertToInvoice(req, res)`** — `created(res, await service.convertToInvoice(ctx(req), req.params.id!))`.
4. **`deals/routes.ts`** — `dealsRouter.post('/:id/convert-to-invoice', ...requireTenant, validate(uuidIdParamSchema, "params"), asyncHandler(controller.convertToInvoice))`. NO `requireRole('ADMIN')` — matches the open `POST /invoices` policy.
5. **Tests** `deal-convert-to-invoice.test.ts` (5 cases):
   - **AC**: WON deal → 201 with `{ invoiceId }`; the invoice exists with `status='DRAFT'`, has 1 line item with `description = deal.title`, `unitPriceCents = deal.valueCents`, `taxRatePercent = 18`, `customerSnapshot.name = contact.name`, `dueDate = +30 days`.
   - OPEN deal → 409 `DEAL_NOT_WON`.
   - LOST deal → 409 `DEAL_NOT_WON`.
   - Cross-tenant id → 404.
   - Tenant without GSTIN → 422 `TENANT_STATE_REQUIRED` (inherited from invoiceService — proves we're delegating, not bypassing the GST guard).

**FE:**
1. **`useConvertDealToInvoice.ts`** — `useMutation<{ invoiceId: string }, ApiClientError, string>(id => api.post('/deals/' + id + '/convert-to-invoice').then(r => r.data))`. On success: `qc.invalidateQueries({ queryKey: ['invoices', 'list'] })`.
2. **`DealFormPage.tsx`** — when `isEdit && deal && deal.status === 'WON'`: render a "Create invoice" button (emerald-tinted outline, `Receipt` icon) next to the form's existing buttons. `onConvert`: fire the mutation; on success `toast.success('Invoice draft created')` → `navigate('/invoices/' + invoiceId)`. On error: `toast.error(err.message)` (handles `TENANT_STATE_REQUIRED` → user-friendly "Set a GSTIN in Workspace Settings before converting").

## 5. Acceptance Verification
| AC | Proof |
|---|---|
| 1 | `deal-convert-to-invoice.test.ts::WON deal → 201 + new invoice exists with correct snapshot, line item, status DRAFT, dueDate=+30`. Manual: in dev, open a WON deal → click "Create invoice" → lands on /invoices/<id> with the form pre-filled. |

## 6. Definition of Done
**BE:** `POST /deals/:id/convert-to-invoice` ships, delegates to `invoiceService.create` (no duplicated invoice logic), 5 new tests + 1 AC green, 235+ existing tests still green, ESLint + typecheck clean.
**FE:** "Create invoice" button on WON deals only; success → navigate to the prefilled invoice form; web typecheck clean.
**Ship:** Postman EPIC 7 + `Convert WON deal → invoice` · PR linked to Jira `7.4`.

## 7. Notes / Decisions
- **No back-link column on Deal or Invoice** — adding `invoice_id` on Deal would be wrong as soon as one-deal-many-invoices (milestone billing, P3) lands. Adding `deal_id` on Invoice would be misleading because invoices are also created from scratch and from contact-level CTAs (later). The `notes` breadcrumb (`"Created from deal: <title>"`) is enough for a P1 audit trail.
- **Default `taxRatePercent = 18`, NOT zero** — alternative we considered was prefilling 0% so `invoice.totalCents === deal.valueCents` exactly. Rejected: 18% is the realistic GST rate for B2B services in India and most users want the invoice total to be `deal value + GST`. A user with a 0%/5%/12% rate edits the prefilled line; users with the standard rate save one click. HubSpot/Pipedrive default to a configured rate, not zero.
- **Delegate to `invoiceService.create`, not raw inserts** — the convert path benefits automatically when invoice creation gains features (audit log, numbering tweaks, snapshot fields). Keeping a parallel write path would silently rot.
- **No "already-converted" guard** — see Idempotency note in §2. The non-link decision means the server has nothing to check against. The UI gives one clear button + a toast on success; intentional re-conversion (e.g. corrected version) stays possible.
- **`customerSnapshot.address` and `.gstin` left empty on prefill** — Contact doesn't carry them in current schema (Story 3.3); reaching into Tenant for tenant-side GSTIN doesn't make sense (that's the seller, not the buyer). Empty values let the user fill in the right buyer GSTIN at invoice-edit time (which then drives CGST/SGST vs IGST via existing GST logic).
- **MEMBER role allowed** — sales reps own deals end-to-end including the "we won, send the invoice" handoff. Forcing ADMIN approval would be a workflow story (P3 deal-stage approvals), not a P1 RBAC choice.

