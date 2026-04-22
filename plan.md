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

**Jira ID:** `3.6` · **Epic:** CRM — Leads & Contacts · **Priority / Points:** `P2 | 5`
**Title:** CSV Import for Leads (≤ 1000 rows, per-row error report)
**Description:** Bulk-create leads from a CSV file. Valid rows are inserted under the caller's tenant; invalid rows come back in a per-row error report so the user can fix and re-upload. Hard cap at 1000 rows keeps the import synchronous (fits a single request); larger files belong to a P3 background-worker story.
**Acceptance Criteria:**
- A valid CSV uploaded to `POST /leads/import` returns `{ totalRows, inserted, errors[] }`; valid rows land in the DB and the inserted count matches the row count minus errors.
- A CSV with > 1000 data rows is rejected with **422 `CSV_TOO_MANY_ROWS`** before any insert happens.

---

## 2. Context Check
- **Deps:** 2.2+2.3 (tenant ctx + extension auto-stamps `tenantId` on `Lead`), 1.5 (RBAC), 3.1+3.2+3.4 (Lead model + assignee semantics), 1.6 (`/users` member directory for assignee resolution).
- **Migrations:** none — reuses the existing `Lead` schema.
- **Env:** none.
- **New infra:** `csv-parse` package · `csvUpload` multer instance (memoryStorage, 1 MB cap, MIME allowlist) · per-row validator that pipes through `leadCreateSchema` and resolves `assignee_email` against a one-shot `tenant members` map.
- **FE:** "Import CSV" button on `LeadsListPage` toolbar · `ImportLeadsDialog` with drag-drop file zone, sample-CSV link, post-upload result panel (counts + per-row error table + Download errors as CSV).

## 3. Files to Touch
| Layer | Path |
|---|---|
| DB | none |
| Shared | `packages/shared-types/src/leadImport.ts` (export from `index.ts`) — `LeadImportRowError`, `LeadImportResult`, `LEAD_CSV_HEADERS`, `LEAD_CSV_REQUIRED` |
| API | `apps/api/src/shared/upload.ts` (add `csvUpload` + `MAX_CSV_BYTES`, `MAX_CSV_ROWS`) · `apps/api/src/modules/leads/import/{service,controller,routes}.ts` · `apps/api/src/modules/leads/routes.ts` (mount `/import`) · `apps/api/package.json` (+ `csv-parse`) |
| Tests | `apps/api/src/modules/leads/import/lead-import.test.ts` |
| FE | `apps/web/src/features/leads/api/useImportLeads.ts` · `apps/web/src/features/leads/components/ImportLeadsDialog.tsx` · `apps/web/src/features/leads/pages/LeadsListPage.tsx` (toolbar Import button) |
| Postman | EPIC 3 folder: Import leads (CSV) |

## 4. Implementation Steps
**BE:**
1. **Install** `csv-parse` (sync API: `parse(buf, { columns: true, skip_empty_lines: true, trim: true })`).
2. **shared-types/leadImport.ts**: `LEAD_CSV_HEADERS = ['name','email','phone','company','source','status','assignee_email','notes']` (only `name` required; rest optional). DTOs: `LeadImportRowError = { row: number; field?: string; message: string }`; `LeadImportResult = { totalRows: number; inserted: number; errors: LeadImportRowError[] }`.
3. **shared/upload.ts**: export `csvUpload = multer({ storage: memoryStorage(), limits: { fileSize: 1 * 1024 * 1024, files: 1 }, fileFilter: allow `text/csv | text/plain | application/vnd.ms-excel` })`. Reuse `mapMulterError` so `LIMIT_FILE_SIZE` → 422 `CSV_TOO_LARGE`, bad mime → 422 `CSV_BAD_MIME`.
4. **leads/import/service.ts**: `importCsv(ctx, buffer)` —
   a. `parse(buffer, { columns: true, skip_empty_lines: true, trim: true })` → records[].
   b. If `records.length > 1000`: throw `AppError('CSV_TOO_MANY_ROWS', 422, 'CSV exceeds 1000-row limit', undefined, { rowCount, max: 1000 })`.
   c. One-shot member lookup: `prisma.user.findMany({ where: { tenantId: ctx.tenantId }, select: { id, email } })` → `byEmail: Map<string,string>`.
   d. Per row (1-indexed for human reporting): trim, lowercase email/assignee_email; validate `name` required; coerce/validate `status` against `LEAD_STATUSES`; if `assignee_email` set, resolve via map (fail row with `ASSIGNEE_NOT_IN_TENANT` if missing); collect into `validRows[]` or `errors[]`.
   e. `prisma.lead.createMany({ data: validRows.map(r => ({...r, createdByUserId: ctx.userId})) })` (extension auto-stamps `tenantId`). Cast `data` to `never` for the same reason as other create paths.
   f. Return `{ totalRows: records.length, inserted: validRows.length, errors }`.
5. **leads/import/controller.ts**: `csvUpload.single('file')` wrapper that maps multer errors then calls service.
6. **leads/import/routes.ts**: `POST /` under `...requireTenant` (any authed user can import — no RBAC gate; matches "create lead" permission). `leadsRouter.use("/import", importRouter)` in leads/routes.ts.
7. **Tests** (`lead-import.test.ts`): valid 5-row CSV → 200 `{ totalRows: 5, inserted: 5, errors: [] }`, rows in DB with caller's tenant; mixed CSV (some bad emails / bad status / missing names) → valid rows inserted + corresponding row indices in `errors`; CSV w/ 1001 data rows → 422 `CSV_TOO_MANY_ROWS`; 1.5 MB file → 422 `CSV_TOO_LARGE`; `text/plain` non-csv → 422 `CSV_BAD_MIME`; `assignee_email` belonging to tenant → assigneeId set; `assignee_email` from another tenant → row error `ASSIGNEE_NOT_IN_TENANT`; cross-tenant isolation (caller A's import never lands in tenant B).

**FE:**
1. **`useImportLeads`**: mutation that POSTs `FormData` (`file`) with `Content-Type: multipart/form-data`; on success invalidates `['leads','list']`.
2. **`ImportLeadsDialog`**: drag-drop file zone (mirrors `LogoDropzone` pattern). Shows selected filename + size. Pre-upload guard rejects > 1 MB or non-`.csv`. "Sample CSV" link triggers a download of an inlined header + 2 example rows. After upload: summary card (`✓ <inserted> inserted · <errors.length> errors`), error table (Row · Field · Message) with `Download errors as CSV` button (re-emits the failing rows + the API messages so the user can fix in Excel and re-import). Sonner success/error.
3. **`LeadsListPage`**: add `<Button variant="outline">` next to "+ New lead" labelled "Import CSV" (icon `Upload`). Opens `ImportLeadsDialog`.

## 5. Acceptance Verification
| AC | Proof |
|---|---|
| 1 | `lead-import.test.ts::valid CSV → 200 { inserted == valid rows }; mixed CSV → only valid rows persist + errors[] lists row #s/messages`. |
| 2 | `lead-import.test.ts::CSV with 1001 rows → 422 CSV_TOO_MANY_ROWS; tenant.lead.count() unchanged after the failed call`. |

## 6. Definition of Done
**BE:** `POST /leads/import` shipped under `requireTenant` · per-row validation incl. assignee resolution · 1000-row + 1 MB caps + image-mime guard · all new tests + isolation green · 125+ existing tests still green · ESLint clean.
**FE:** Import button on Leads page · drag-drop dialog · sample-CSV download · post-upload summary + error table + download-errors-as-CSV · sonner on every action · web typecheck clean.
**Ship:** Postman EPIC 3 folder gains Import leads (multipart) · API+web typecheck clean · PR linked to Jira `3.6`.

## 7. Notes / Decisions
- **Single-step import, not dry-run** — story scope is "insert + report". A `?dryRun=true` preview lands in a follow-up "Import preview" story so we don't over-build.
- **No dedupe** — duplicate emails within the CSV or against existing leads still insert. Dedupe (and merge UX) is a separate concern; the duplicate-warning pattern from Story 3.3 (Contacts) is the obvious reuse target.
- **Hard cap 1000 rows + 1 MB** — keeps the import synchronous and protects the request path. Background-worker imports for higher caps land in P3 alongside RabbitMQ.
- **`assignee_email` resolution per row** — silent fallback to "unassigned" would mask data-entry mistakes. Better to surface a row error with `ASSIGNEE_NOT_IN_TENANT` so the user can fix it before re-import.
- **Header-driven, order-agnostic** — column lookup is by header name, not position. Extra columns are ignored. Required: `name`. All other columns optional.
