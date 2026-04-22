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

**Jira ID:** `4.1 + 4.3` · **Epic:** Invoice (Basic) · **Priority / Points:** `P0 | 13`
**Title:** Invoice CRUD + tenant-scoped sequential numbering (`INV-YYYY-NNNN`)
**Description:** Full invoice CRUD with line items, server-computed totals (subtotal / tax / total), and an atomic per-tenant-per-year sequence so concurrent requests can never collide. Editing a `SENT` invoice is allowed but recorded in an audit log (money moves require an evidence trail).
**Acceptance Criteria:**
- POST `/invoices` with 3 line items returns subtotal/tax/total computed from the line rates (FE input is ignored for totals) and a freshly assigned `number`.
- Tenant A's first three invoices in 2026 are `INV-2026-0001 / -0002 / -0003`; tenant B starts at `-0001` independently.
- 25 concurrent `POST /invoices` against the same tenant produce 25 distinct sequential numbers (no duplicates).
- Editing a `DRAFT` invoice persists changes and **never** rotates the number.
- Editing a `SENT` invoice succeeds and writes a row to `invoice_audit_log` with action `EDITED_AFTER_SENT`, the actor, and a diff summary.

---

## 2. Context Check
- **Deps:** 2.2+2.3 (tenant ctx + extension), 1.5 (RBAC), 3.3 (Contact — invoice billed to a contact).
- **Migrations:** `add_invoices` — `InvoiceStatus` enum (`DRAFT/SENT/PAID/VOID/OVERDUE`), `invoices`, `invoice_line_items`, `invoice_counters` (composite PK `(tenant_id, year)`), `invoice_audit_log`. All money columns are `BIGINT` cents (no float drift).
- **Env:** none.
- **New infra:** `Invoice`, `InvoiceLineItem`, `InvoiceAuditLog` added to `TENANT_SCOPED_MODELS` (`InvoiceCounter` stays OFF — counter writes use raw SQL via `rawPrisma()`, intentional cross-row UPSERT) · `invoices/numbering.ts` helper using a single atomic `INSERT … ON CONFLICT DO UPDATE … RETURNING` to bump the per-tenant counter · totals calculator (cents-only; no `Number` math on currencies).
- **FE:** new `/invoices` route + sidebar nav · `InvoicesListPage` (paged table) · `InvoiceFormPage` for create + edit (line-item grid with add/remove, live FE preview of totals — server stays authoritative) · `EditSentInvoiceWarningDialog` (typed-confirm before saving edits to a `SENT` invoice).

## 3. Files to Touch
| Layer | Path |
|---|---|
| DB | `packages/db/prisma/schema.prisma` (+ 4 models, 1 enum) · `packages/db/prisma/migrations/<ts>_add_invoices/migration.sql` (hand-written, applied to dev + `crm_test`) |
| Shared | `packages/shared-types/src/invoice.ts` (export from `index.ts`) — `INVOICE_STATUSES`, `invoiceCreateSchema`, `invoiceUpdateSchema`, `invoiceListQuerySchema`, `Invoice` DTO with `lines[]` + `customerSnapshot` |
| API | `apps/api/src/shared/db.ts` (register the 3 scoped models) · `apps/api/src/modules/invoices/{schema,service,controller,routes,numbering,totals}.ts` · `apps/api/src/app.ts` (mount `/invoices`) · `apps/api/eslint.config.js` (exempt `numbering.ts` from raw-SQL rule) |
| Tests | `apps/api/src/modules/invoices/{invoice-crud,invoice-numbering,invoice-edit-sent-audit,invoice-isolation}.test.ts` |
| FE | `apps/web/src/features/invoices/{api/{useInvoices,useInvoice,useCreateInvoice,useUpdateInvoice,useDeleteInvoice}.ts,pages/{InvoicesListPage,InvoiceFormPage}.tsx,components/{LineItemsEditor,InvoiceStatusPill,EditSentInvoiceWarningDialog}.tsx,schema.ts,utils/totals.ts}` · `apps/web/src/app/{router,Sidebar}.tsx` |
| Postman | EPIC 4 folder: Create / List / Get / Update / Delete invoice |

## 4. Implementation Steps
**BE:**
1. **Schema + migration** (4 models, 1 enum). `Invoice { id, tenantId, number, numberSeq, year, status @default(DRAFT), contactId?, customerSnapshot Json, issueDate, dueDate?, currency @default("INR"), notes?, subtotalCents BigInt, taxCents BigInt, totalCents BigInt, createdByUserId, sentAt?, ts }`. `InvoiceLineItem { id, tenantId, invoiceId, position, description, quantity Decimal(12,3), unitPriceCents BigInt, taxRatePercent Decimal(5,2), lineSubtotalCents, lineTaxCents, lineTotalCents }`. `InvoiceCounter { tenantId, year, lastSeq, @@id([tenantId,year]) }`. `InvoiceAuditLog { id, tenantId, invoiceId, action, actorUserId, diff Json, createdAt }`. Indexes: `(tenantId, status, issueDate desc)`, `(tenantId, contactId)`, `@@unique([tenantId, number])`. Hand-write SQL into `migrations/<ts>_add_invoices/migration.sql`; apply via `prisma migrate deploy` to dev + `crm_test`.
2. **shared-types/invoice.ts**: `INVOICE_STATUSES` const · `invoiceLineSchema` (description 1–500, quantity > 0, unitPriceCents int ≥ 0, taxRatePercent 0–100) · `invoiceCreateSchema` (`contactId? uuid`, `customerSnapshot { name, email?, address?, gstin? }` from contact at create time, `issueDate`, `dueDate?`, `currency` default `INR`, `notes?`, `lines: [≥1, ≤200]`) · `invoiceUpdateSchema = .partial()` (full-replace lines if provided) · `invoiceListQuerySchema` (paging + `status` + `contactId` + `q` on number) · `Invoice` DTO including `lines[]`, computed totals, `createdBy {id,email,name}`.
3. **shared/db.ts**: add `"Invoice"`, `"InvoiceLineItem"`, `"InvoiceAuditLog"` to `TENANT_SCOPED_MODELS`. Keep `"InvoiceCounter"` OFF — counter writes use raw SQL via `rawPrisma()`.
4. **invoices/numbering.ts**: `nextNumber(rawClient, tenantId, year)` returns `{ number, seq }` via single SQL: `INSERT INTO invoice_counters (tenant_id, year, last_seq) VALUES ($1,$2,1) ON CONFLICT (tenant_id, year) DO UPDATE SET last_seq = invoice_counters.last_seq + 1 RETURNING last_seq`. Format `INV-${year}-${seq.toString().padStart(4,"0")}`. ESLint-exempt this file.
5. **invoices/totals.ts**: pure helper — given parsed lines returns per-line + grand totals. All math in BigInt cents. Per-line: `lineSubtotal = round(qty * unitPriceCents)`, `lineTax = round(lineSubtotal * taxRate / 100)`, `lineTotal = lineSubtotal + lineTax`. Grand totals are sums of line totals. No `Number` arithmetic on currencies.
6. **invoices/service.ts**: `create` — opens tx, calls `nextNumber(tx, tenantId, year(issueDate))`, runs `totals` helper, inserts `Invoice` + `InvoiceLineItem[]`. `list`/`byId` (with lines + createdBy expansion). `update` — DRAFT freely; if status === SENT, build a `diff` of changed top-level fields + a lines hash, write `invoice_audit_log` row, then update. **Number is never recomputed on update.** `remove` — DRAFT only; SENT returns `409 INVOICE_NOT_DRAFT` (void flow lands later). `delete` gated by `requireRole('ADMIN')`.
7. **invoices/routes.ts**: `POST /` · `GET /` · `GET /:id` · `PATCH /:id` · `DELETE /:id (ADMIN+)`. Mount at `/invoices`.
8. **Tests**: invoice-crud (3-line totals math in cents; bad payload 400; PATCH on DRAFT keeps number). invoice-numbering: serial 3 → `0001/0002/0003`; tenant B starts at `0001`; **`Promise.all` of 25 concurrent creates → 25 distinct numbers** (the headline atomicity AC). invoice-edit-sent-audit: flip a fixture invoice to SENT via raw, PATCH → 200 + `invoice_audit_log` row with action + diff + actor; number unchanged. invoice-isolation: tenant A → 404 on B's invoice for get/update/delete.

**FE:**
1. **Hooks**: 5 standard mutations/queries. Key `['invoices','list',query]`, `['invoices','detail',id]`. `useUpdateInvoice` + `useDeleteInvoice` are pessimistic (money moves).
2. **`utils/totals.ts`** mirroring server: live FE preview while editing line items. Server stays authoritative; preview is just for UX.
3. **`InvoicesListPage`**: eyebrow→headline→subhead, table (Number · Customer · Status · Issue · Due · Total), `+ New invoice` CTA. Server-paginated; status filter Select; search by number.
4. **`InvoiceFormPage`** (`/invoices/new` and `/invoices/:id`): two-column layout — left is the line-items grid (add/remove rows; columns: Description / Qty / Unit (₹) / Tax % / Line total), right is the customer picker (autocomplete from contacts, snapshots into the form on select), issue/due dates, notes, **live totals card**. Sticky bottom toolbar with Save / Discard. On `SENT` invoice + dirty → opens `EditSentInvoiceWarningDialog` ("This invoice has been sent. Edits will be logged in the audit trail.") with typed-confirm before submit.
5. **`InvoiceStatusPill`**: DRAFT=slate, SENT=blue, PAID=emerald, VOID=rose, OVERDUE=amber. Reuses shared `Badge`.
6. **Router + Sidebar**: `/invoices`, `/invoices/new`, `/invoices/:id`. Sidebar Workspace section gets "Invoices" (icon `Receipt`).

## 5. Acceptance Verification
| AC | Proof |
|---|---|
| 1 | `invoice-crud.test.ts::POST /invoices with 3 lines → response totals match a manual cents calc; response.number matches /^INV-\d{4}-\d{4}$/`. |
| 2 | `invoice-numbering.test.ts::serial create x3 → 0001/0002/0003; new tenant → starts 0001`. |
| 3 | `invoice-numbering.test.ts::Promise.all of 25 → new Set(numbers).size === 25; max seq === 25`. |
| 4 | `invoice-crud.test.ts::PATCH on DRAFT → row.number unchanged; row.subtotalCents updated`. |
| 5 | `invoice-edit-sent-audit.test.ts::PATCH on SENT → 200; invoice_audit_log row exists with action 'EDITED_AFTER_SENT' + diff; number unchanged`. |

## 6. Definition of Done
**BE:** schema + migration applied to dev + `crm_test` · 3 models in `TENANT_SCOPED_MODELS` · 5 endpoints + numbering + totals helpers · all 5 ACs proven · isolation green · 134+ existing tests still green · ESLint clean (`numbering.ts` exempt with rationale comment).
**FE:** `/invoices` list + `/invoices/new` + `/invoices/:id` work end-to-end · live totals preview · DRAFT vs SENT edit flow with typed-confirm warning · sidebar nav · sonner everywhere · web typecheck clean.
**Ship:** Postman EPIC 4 folder updated · API+web typecheck clean · PR linked to Jira `4.1+4.3`.

## 7. Notes / Decisions
- **Counter table over PG `SEQUENCE`** — native sequences are global; per-tenant SEQUENCEs would mean DDL on every signup. A `(tenant_id, year, last_seq)` row + `INSERT … ON CONFLICT DO UPDATE … RETURNING last_seq` is equally collision-free using ordinary table ops.
- **Customer snapshot at issue time** — `customerSnapshot` is JSONB on the invoice; later edits to the linked Contact don't mutate already-issued invoices (compliance + audit).
- **Money in BigInt cents** — all monetary columns `BIGINT`; quantity is `Decimal(12,3)`. No `Number` math on currency anywhere.
- **`update` never rotates `number`** — explicit assertion in tests (AC4 + AC5). Voiding is a separate story; for now, deleting SENT returns 409.
- **`EDITED_AFTER_SENT` audit** lands in a tiny dedicated `invoice_audit_log` table — promotion to a tenant-wide audit log is a later platform story.
