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

**Jira ID:** `4.5` · **Epic:** Invoice (Basic) · **Priority / Points:** `P1 | 3`
**Title:** Invoice Status Lifecycle — Cancel + daily Overdue cron
**Description:** Lock down the status transitions: rename `VOID → CANCELLED` (matches the Jira spec), add a `Cancel` action (DRAFT/SENT/OVERDUE → CANCELLED), and a daily background job that flips `SENT` invoices past their due date to `OVERDUE`. Editing a `CANCELLED` invoice is forbidden.
**Acceptance Criteria:**
- A `SENT` invoice with `due_date < today` and `status != PAID/CANCELLED` is flipped to `OVERDUE` when the daily worker runs (proven via direct call to `processOverdueBatch()` — no waiting on real time).
- `PATCH /invoices/:id` on a `CANCELLED` invoice → `409 INVOICE_CANCELLED`. UI disables every editable field and hides Save / Send / Cancel.
- `POST /invoices/:id/cancel` on DRAFT|SENT|OVERDUE → 200 with status `CANCELLED`; on PAID → `409 INVOICE_CANNOT_CANCEL_PAID`; on already-CANCELLED → `409 INVOICE_ALREADY_CANCELLED`.

---

## 2. Context Check
- **Deps:** 4.1+4.3 (Invoice CRUD + status enum), 4.4+4.6 (Send already flips DRAFT→SENT and is the upstream of OVERDUE).
- **Migrations:** `rename_void_to_cancelled` — `ALTER TYPE "InvoiceStatus" RENAME VALUE 'VOID' TO 'CANCELLED'` (PG ≥ 10). No data loss; `VOID` rows (none in dev/test today) become `CANCELLED`.
- **Env:** `OVERDUE_CRON` (default `0 1 * * *` — 01:00 daily, IST host time).
- **New infra:** `node-cron` package · `modules/invoices/overdue.ts` (`processOverdueBatch()` pure function + `startOverdueScheduler()` / `stopOverdueScheduler()` lifecycle hooks, mirrors EmailWorker pattern) · `service.cancel(ctx,id)` · update-guard rejects edits when status is CANCELLED.
- **FE:** `useCancelInvoice` hook · `CancelInvoiceDialog` (typed-confirm) · `InvoiceFormPage` adds Cancel button (visible when status ∈ {DRAFT, SENT, OVERDUE}); when status === CANCELLED, all line-item inputs + customer block + dates are disabled and Save / Send / Cancel buttons are hidden — only "Download PDF" remains, plus a slate banner "This invoice was cancelled on …".

## 3. Files to Touch
| Layer | Path |
|---|---|
| DB | `packages/db/prisma/schema.prisma` (rename enum value) · `packages/db/prisma/migrations/<ts>_rename_void_to_cancelled/migration.sql` (dev + `crm_test`) |
| Shared | `packages/shared-types/src/invoice.ts` — rename `VOID → CANCELLED` in `INVOICE_STATUSES` |
| API | `apps/api/package.json` (+ `node-cron`) · `apps/api/src/shared/config.ts` (+ `overdueCron`) · `apps/api/src/modules/invoices/{service,controller,routes,overdue}.ts` (cancel + update-guard + scheduler) · `apps/api/src/server.ts` (boot/stop the scheduler) |
| Tests | `apps/api/src/modules/invoices/{invoice-cancel,invoice-overdue-cron}.test.ts` |
| FE | `apps/web/src/features/invoices/api/useCancelInvoice.ts` · `apps/web/src/features/invoices/components/{CancelInvoiceDialog,InvoiceStatusPill}.tsx` (rename VOID label) · `apps/web/src/features/invoices/pages/InvoiceFormPage.tsx` (Cancel button, disabled-when-cancelled) |
| Postman | EPIC 4: `Cancel invoice` |

## 4. Implementation Steps
**BE:**
1. **Migration**: `ALTER TYPE "InvoiceStatus" RENAME VALUE 'VOID' TO 'CANCELLED';` — atomic in PG. Apply to dev + `crm_test`. Update Prisma schema enum (remove `VOID`, add `CANCELLED` in same position so other ordering is unchanged).
2. **shared-types/invoice.ts**: `INVOICE_STATUSES = ['DRAFT','SENT','PAID','CANCELLED','OVERDUE'] as const` (replaces `VOID`). FE imports update automatically through the type-checker.
3. **Install** `node-cron` (~10 KB) + `@types/node-cron`. Add `overdueCron: process.env.OVERDUE_CRON ?? "0 1 * * *"` to `config.ts`.
4. **`invoices/service.ts`** — extend guards:
   - `update`: if `existing.status === 'CANCELLED'` → `throw new AppError('INVOICE_CANCELLED', 409, 'Cancelled invoices cannot be edited')`. Place check BEFORE the SENT-audit branch.
   - New `cancel(ctx, id)`: load invoice; if status === `PAID` → 409 `INVOICE_CANNOT_CANCEL_PAID`; if `CANCELLED` → 409 `INVOICE_ALREADY_CANCELLED`; else update `status='CANCELLED'`, return DTO. The cancel itself does **not** rotate the invoice number.
5. **`invoices/overdue.ts`** (new):
   - `processOverdueBatch(): Promise<{ flipped: number }>` — `prisma().invoice.updateMany({ where: { status: 'SENT', dueDate: { lt: new Date(/* today midnight UTC */) } }, data: { status: 'OVERDUE' } })`. Uses `rawPrisma()` (cross-tenant by design — runs across every tenant nightly). Returns the count for logging + tests.
   - `startOverdueScheduler()` — `cron.schedule(config.overdueCron, () => processOverdueBatch().catch(logger.error))`. `unref()` the timer. Mirrors EmailWorker lifecycle.
   - `stopOverdueScheduler()` — destroys the cron task on SIGINT/SIGTERM.
6. **`invoices/controller.ts`** + **`routes.ts`**: add `cancel` handler + `POST /:id/cancel` (gated by `requireRole('ADMIN')` — destructive money action).
7. **`server.ts`**: call `startOverdueScheduler()` after listen + `stopOverdueScheduler()` on shutdown.
8. **Tests**:
   - `invoice-cancel.test.ts`: DRAFT/SENT/OVERDUE → 200 + status CANCELLED; PAID → 409 `INVOICE_CANNOT_CANCEL_PAID`; CANCELLED → 409 `INVOICE_ALREADY_CANCELLED`; PATCH on CANCELLED → 409 `INVOICE_CANCELLED`; cross-tenant → 404; MEMBER cancel → 403.
   - `invoice-overdue-cron.test.ts`: seed via `rawPrisma()`: a SENT past-due → flipped; a SENT not-yet-due → untouched; a PAID past-due → untouched; a CANCELLED past-due → untouched; a SENT with `dueDate=null` → untouched. Calls `processOverdueBatch()` directly (no real-time wait).

**FE:**
1. **`useCancelInvoice`** — `POST /invoices/:id/cancel`; `setQueryData(['invoices','detail',id])` + invalidate the list.
2. **`CancelInvoiceDialog`** — typed-confirm "type cancel" dialog (irreversible action). Shows the invoice number + total in the body. Primary button rose-tinted.
3. **`InvoiceStatusPill`** — rename `VOID → CANCELLED` (color stays rose).
4. **`InvoiceFormPage`**:
   - When `existing.status === 'CANCELLED'`: render a slate banner above the form ("This invoice was cancelled on …"), set the form's `disabled` prop on every input (line items, customer, dates, notes), hide Save / Send / Cancel — keep Download PDF visible.
   - Otherwise, when status ∈ {DRAFT, SENT, OVERDUE}: add a `Cancel` button (outline, rose-tinted) next to Send. Opens the dialog.

## 5. Acceptance Verification
| AC | Proof |
|---|---|
| 1 | `invoice-overdue-cron.test.ts::SENT past-due → processOverdueBatch flips status to OVERDUE; PAID + CANCELLED + null-due-date untouched`. |
| 2 | `invoice-cancel.test.ts::PATCH on CANCELLED → 409 INVOICE_CANCELLED`; FE inputs are disabled (manual smoke) when status==CANCELLED. |
| 3 | `invoice-cancel.test.ts::POST /cancel on DRAFT|SENT|OVERDUE → 200 with status=CANCELLED; PAID → 409 INVOICE_CANNOT_CANCEL_PAID; already-CANCELLED → 409 INVOICE_ALREADY_CANCELLED`. |

## 6. Definition of Done
**BE:** enum renamed (`VOID → CANCELLED`) + migration applied to dev + `crm_test` · cancel endpoint shipped · update-guard blocks CANCELLED · overdue scheduler boots with the API and stops on shutdown · all new tests + 3 ACs green · 161+ existing tests still green · ESLint clean.
**FE:** Cancel button + typed-confirm dialog · CANCELLED invoices render read-only with the cancelled banner · status pill renamed · web typecheck clean.
**Ship:** Postman EPIC 4 + `Cancel invoice` · API+web typecheck clean · PR linked to Jira `4.5`.

## 7. Notes / Decisions
- **`node-cron` over an external scheduler** — single-Node monolith, runs in the same process as the API. P3+ swap: replace the scheduler with a RabbitMQ-backed periodic worker so multi-replica deploys don't double-flip.
- **`processOverdueBatch` uses `rawPrisma()`** — intentionally cross-tenant; the cron sweeps every tenant in one statement and the table column itself carries the tenant id, so there's no leakage.
- **PATCH guard says CANCELLED only** — PAID is allowed to be edited (e.g., notes after a payment lands). Stricter PAID-immutable lands when the payment-reconciliation story (8.x) needs the invariant.
- **Cancel does NOT re-issue the invoice number** — same compliance reasoning as the SENT edit flow.
- **OVERDUE flip is one-way at the scheduler level** — once an invoice is `OVERDUE`, paying it via the (future) payments flow will move it to `PAID`; the scheduler never moves rows BACK to `SENT` if the user edits the due date forward. Editing the due date stays the user's responsibility for now.
