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

**Jira ID:** `4.2` · **Epic:** Invoice (Basic) · **Priority / Points:** `P0 | 5`
**Title:** GST Calculation — CGST + SGST (intra-state) or IGST (inter-state)
**Description:** Split each line's existing `taxRatePercent` into the correct GST components based on the **place of supply** rule: same state as the tenant ⇒ CGST + SGST (split 50/50); different state ⇒ IGST (full). The total tax amount is unchanged; only the breakdown changes (legal/reporting requirement, not arithmetic).
**Acceptance Criteria:**
- Tenant `27...` (MH) + customer `27...` (MH) → 18% line splits into 9% CGST + 9% SGST; `igstCents = 0`.
- Tenant `27...` (MH) + customer `29...` (KA) → 18% line becomes 18% IGST; `cgstCents = sgstCents = 0`.
- Customer with no GSTIN → defaults to tenant's state (intra-state), so CGST + SGST.
- Tenant with no GSTIN → `POST /invoices` rejects with `422 TENANT_STATE_REQUIRED`.

---

## 2. Context Check
- **Deps:** 4.1+4.3 (Invoice + lines + customerSnapshot + totals helper).
- **Migrations:** `add_invoice_gst_breakdown` — `Invoice` adds `taxType` (`INTRA_STATE/INTER_STATE` enum), `tenantStateCode CHAR(2)`, `customerStateCode CHAR(2)?`, `cgstCents/sgstCents/igstCents BIGINT @default(0)`. `InvoiceLineItem` adds `lineCgstCents/lineSgstCents/lineIgstCents BIGINT @default(0)`. Defaults backfill existing rows safely.
- **Env:** none.
- **New infra:** `gst.ts` helper (`stateCodeFromGstin`, `splitLineTax`, `pickTaxType`) · `INDIAN_STATE_CODES` map for display · totals helper extended to emit the breakdown · service derives `taxType`/state codes once at create time and **snapshots them on the row** (so editing the customer's GSTIN later doesn't mutate the issued invoice).
- **FE:** form's totals card shows the breakdown ("CGST 9% · ₹X" / "SGST 9% · ₹X" or "IGST 18% · ₹X") + a small `Intra-state` / `Inter-state` badge near the customer block; live preview matches server using the same helper.

## 3. Files to Touch
| Layer | Path |
|---|---|
| DB | `packages/db/prisma/schema.prisma` (add `TaxType` enum + columns on `Invoice` + `InvoiceLineItem`) · `packages/db/prisma/migrations/<ts>_add_invoice_gst_breakdown/migration.sql` (hand-written, dev + `crm_test`) |
| Shared | `packages/shared-types/src/gst.ts` (new) — `INDIAN_STATE_CODES`, `gstStateCodeOf` · `packages/shared-types/src/invoice.ts` — `TAX_TYPES`, breakdown fields on `Invoice` + `InvoiceLineDTO` · `index.ts` exports |
| API | `apps/api/src/modules/invoices/{gst,totals,service}.ts` — `gst.ts` adds `splitLineTax`, `pickTaxType`; `totals.ts` returns breakdown; `service.ts` derives + snapshots state codes + taxType at create time |
| Tests | `apps/api/src/modules/invoices/invoice-gst.test.ts` |
| FE | `apps/web/src/features/invoices/utils/totals.ts` (mirror `splitLineTax`) · `apps/web/src/features/invoices/pages/InvoiceFormPage.tsx` (breakdown rows + tax-type badge + tenant-GSTIN-missing notice) |
| Postman | EPIC 4 — Create-invoice example body comment notes MH-vs-KA GSTIN flip |

## 4. Implementation Steps
**BE:**
1. **Schema + migration**: add `enum TaxType { INTRA_STATE INTER_STATE }`. `Invoice` gains `taxType TaxType`, `tenantStateCode String @db.Char(2)`, `customerStateCode String? @db.Char(2)`, `cgstCents/sgstCents/igstCents BIGINT @default(0)`. `InvoiceLineItem` gains `lineCgstCents/lineSgstCents/lineIgstCents BIGINT @default(0)`. Hand-write SQL with safe `DEFAULT`s for existing rows; `prisma migrate deploy` to dev + `crm_test`.
2. **shared-types/gst.ts**: `INDIAN_STATE_CODES: Record<string,string>` (37 codes — `'27': 'Maharashtra'`, `'29': 'Karnataka'`, `'07': 'Delhi'`, …) for display; `gstStateCodeOf(gstin)` returns the first 2 chars iff the GSTIN regex matches, else `null`.
3. **shared-types/invoice.ts**: `TAX_TYPES = ['INTRA_STATE','INTER_STATE'] as const`; extend `Invoice` DTO with `taxType`, `tenantStateCode`, `customerStateCode`, `cgstCents/sgstCents/igstCents`; extend `InvoiceLineDTO` with `lineCgstCents/lineSgstCents/lineIgstCents`.
4. **invoices/gst.ts**: `pickTaxType({tenantStateCode, customerStateCode})` → `'INTRA_STATE'` if equal **or customerStateCode is null** (AC3 default), else `'INTER_STATE'`. `splitLineTax(lineTaxCents: bigint, taxType): {cgst,sgst,igst}` — INTRA: `cgst = (lineTax + 1n) / 2n` (BigInt floor div), `sgst = lineTax - cgst`, `igst = 0n`. INTER: `igst = lineTax`, others `0n`.
5. **invoices/totals.ts**: takes `taxType` arg; returns per-line `{lineCgstCents, lineSgstCents, lineIgstCents}` alongside existing fields, plus aggregates `cgstCents/sgstCents/igstCents`. Pure function.
6. **invoices/service.ts** `create`: load tenant via `rawPrisma().tenant.findUnique({select:{gstin:true}})`; derive `tenantStateCode = gstStateCodeOf(tenant.gstin)`; if `null` → `throw new AppError('TENANT_STATE_REQUIRED', 422, 'Set a GSTIN in Workspace Settings before issuing invoices')`. Derive `customerStateCode = gstStateCodeOf(input.customerSnapshot.gstin) ?? null`. `taxType = pickTaxType({tenantStateCode, customerStateCode})`. Pass into `computeTotals`. Persist `taxType`, `tenantStateCode`, `customerStateCode`, per-line + grand breakdowns. **`update`** recomputes only when `lines` (or `customerSnapshot.gstin`) is in the patch; `tenantStateCode` snapshot does NOT refresh after issue (see §7).
7. **Tests** (`invoice-gst.test.ts`): seed tenant w/ `gstin '27...'`. (a) customer `27...` → `taxType==='INTRA_STATE'`, `cgst+sgst===lineTax`, `igst===0`. (b) customer `29...` → IGST only. (c) customer no `gstin` → defaults to intra-state with tenant code. (d) tenant has `gstin=null` → 422 `TENANT_STATE_REQUIRED`. (e) **odd-paisa rounding**: `lineTaxCents=99` → `cgst===50`, `sgst===49`, `cgst+sgst===99`. (f) PATCH with new `lines` recomputes breakdown.

**FE:**
1. **`utils/totals.ts`**: import `pickTaxType`/`splitLineTax` from the shared package; live preview matches the server.
2. **`InvoiceFormPage`**: derive a *preview* `taxType` from `useTenant().gstin` + `form.customer.gstin`. Replace the single "Tax" row in the totals card with two rows when intra-state (`CGST` / `SGST`) or one row when inter-state (`IGST`). Add a small `Badge` near the customer block: `Intra-state` (slate) or `Inter-state` (indigo). When tenant GSTIN isn't set, show an inline notice in the totals card linking to `/settings/tenant`.

## 5. Acceptance Verification
| AC | Proof |
|---|---|
| 1 | `invoice-gst.test.ts::tenant 27 + customer 27 → taxType=INTRA_STATE, cgst+sgst=lineTax, igst=0`. |
| 2 | `invoice-gst.test.ts::tenant 27 + customer 29 → taxType=INTER_STATE, igst=lineTax, cgst+sgst=0`. |
| 3 | `invoice-gst.test.ts::tenant 27 + customer no gstin → INTRA_STATE (defaults to tenant state)`. |
| —  | bonus: `invoice-gst.test.ts::tenant has no gstin → 422 TENANT_STATE_REQUIRED`. |

## 6. Definition of Done
**BE:** schema + migration applied to dev + `crm_test` · `gst.ts` helper + extended `totals.ts` · service derives + snapshots `taxType`/state codes at create time · all new tests + 3 ACs + odd-paisa rounding green · 148+ existing tests still green · ESLint clean.
**FE:** form totals card shows the right breakdown live · intra/inter badge near customer block · empty-tenant-GSTIN notice with link to settings · web typecheck clean.
**Ship:** Postman EPIC 4 Create-invoice description updated · API+web typecheck clean · PR linked to Jira `4.2`.

## 7. Notes / Decisions
- **`tenantStateCode` snapshotted at issue time** — never refreshed after create. Same compliance reasoning as `customerSnapshot`: an invoice issued under one state shouldn't silently mutate when the tenant updates their GSTIN later.
- **No new tenant `stateCode` column** — derived from `tenant.gstin` (mandatory for issuing invoices). Avoids two-source-of-truth drift.
- **Customer with no GSTIN defaults to tenant state** (AC3) — legal interpretation for B2C / unregistered customers; CGST+SGST applies.
- **Odd-paisa rounding** — `cgst = (lineTax + 1) / 2` (BigInt floor) so `cgst + sgst === lineTax` exactly, with the extra paisa landing on CGST (industry convention).
- **Per-line `taxRatePercent` stays a single field** — no per-line CGST/SGST/IGST input. The split is a presentation concern derived from the invoice-level `taxType`.
