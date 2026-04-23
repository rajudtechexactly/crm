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

**Jira ID:** `8.3` · **Epic:** Payments · **Priority / Points:** `P1 | 5`
**Title:** Payment History & Receipts — per-payment downloadable PDF
**Description:** AC1 ("2 payments shown with date/amount/method") was already satisfied in Story 8.1+8.2 by `<PaymentsSection>` on the invoice detail page (table with date/method/amount/reference/recordedBy). This story ships AC2 — a per-payment **receipt PDF** mirroring the existing invoice PDF surface (React-PDF + bundled NotoSans font for ₹). New `GET /payments/:id/receipt` returns `application/pdf`; FE adds a "Receipt" button on each row in `PaymentsSection`.
**Acceptance Criteria:**
- Given an invoice with 2 payments, When viewed, Then both shown with date/amount/method.
- Given a payment, When user clicks "Receipt", Then PDF downloads.

---

## 2. Context Check
- **Deps:** 8.1+8.2 (payments service + DTO + PaymentsSection FE). 4.4+4.6 (React-PDF stack — fonts, renderer pattern, authenticated-blob download via `useDownloadInvoicePdf` we mirror).
- **AC1 already shipped** — `<PaymentsSection>` lists every payment with `Date | Method | Amount | Reference | Recorded by`. No code change for AC1; the test file just adds a 2-payment assertion to lock the contract.
- **Receipt PDF surface mirrors invoice PDF:**
  - `modules/payments/pdf/{template,renderer}.tsx` — React-PDF doc with the bundled NotoSans regular/bold (already on disk under `invoices/pdf/fonts`; we reuse via direct relative import — no second copy).
  - Header: tenant logo (data-URL pre-fetched same way invoice PDF does) + tenant name + GSTIN; right side "PAYMENT RECEIPT" + receipt id.
  - Body: linked invoice number, customer snapshot (frozen on the invoice — guarantees the receipt matches what was billed), payment date, payment method, amount in ₹, reference (cheque #/UPI txn/Stripe payment_intent), recorded-by line ("via Stripe" when null).
  - Footer: short "This receipt acknowledges payment received against the above invoice. For accounting questions contact <tenant>." line.
- **Receipt id** — use the payment row's UUID prefixed `RCPT-`. Sequential per-tenant numbering would need another counter table; deferred to P2 alongside invoice number policy work.
- **Endpoint design:** `GET /payments/:id/receipt` (NOT under `/invoices/:id/payments/:pid` — flat is simpler and the FE already has the payment id in the row). Auth-gated via `requireTenant` + `validate(uuidIdParamSchema, "params")`. Reuses the existing payments service's tenant-scoped `Payment.findFirst` for 404 isolation.
- **FE download** mirrors `useDownloadInvoicePdf` exactly: axios `responseType:'blob'`, build a `Blob`, `URL.createObjectURL` + `<a download>` click + revoke. NOT `<a href>` direct — that loses the Authorization header.
- **Out of scope:** receipt numbering (sequential), email-receipt-on-Stripe-success (P2 — reuse the email-outbox once the receipt PDF exists), refund receipts (P2 — entire refund flow is P2).

## 3. Files to Touch
| Layer | Path |
|---|---|
| API (new) | `apps/api/src/modules/payments/pdf/{template,renderer}.tsx` |
| API (modify) | `apps/api/src/modules/payments/{service,controller,routes}.ts` (+ `getReceiptData(ctx, paymentId)`, `receipt` controller, `GET /payments/:id/receipt` on a NEW `paymentsRouter` mounted at `/payments` in app.ts) · `apps/api/src/app.ts` (mount the new router) |
| Tests | `apps/api/src/modules/payments/payment-receipt.test.ts` (covers AC1 contract for 2 payments + AC2 PDF download + cross-tenant 404) |
| FE (new) | `apps/web/src/features/invoices/api/useDownloadReceipt.ts` |
| FE (modify) | `apps/web/src/features/invoices/components/PaymentsSection.tsx` (+ "Receipt" button per row → fires the download hook) |
| Postman | EPIC 8: `Download payment receipt PDF` |

## 4. Implementation Steps
**BE:**
1. **`payments/service.ts::getReceiptData(ctx, paymentId)`** — load payment with `include: { invoice: { select: { number, customerSnapshot, currency, totalCents } } }`. 404 if not found (the scoped extension auto-filters tenantId so cross-tenant naturally 404s). Also load tenant (name, gstin, address, logoUrl) via `prisma().tenant.findUnique({ where: { id: ctx.tenantId } })` — non-scoped (Tenant isn't in `TENANT_SCOPED_MODELS`). Returns the raw bag the renderer needs.
2. **`payments/pdf/template.tsx`** — React-PDF `<Document><Page>...`. Font.register("Noto Sans") pointing at `../../invoices/pdf/fonts/NotoSans-{Regular,Bold}.ttf` (relative path; no font copy — renderInvoicePdf already proves these resolve at runtime via the bundler's asset-url path). Layout: header row (logo + tenant block on left; "PAYMENT RECEIPT" eyebrow + `RCPT-<short-id>` on right), then a 2-column meta grid (Invoice#, Date, Method, Reference), then a single "Amount paid" callout row in 18pt bold, then the customer snapshot block, then the footer note.
3. **`payments/pdf/renderer.tsx`** — `renderReceiptPdf(data): Promise<Buffer>` mirrors `renderInvoicePdf` (same `pdf().toBuffer()` flow + same logo data-URL prefetch helper — extract to `shared/pdf/fetchLogoDataUrl.ts` if duplication bothers; for P1 just copy-paste the 8-line helper to keep modules independent).
4. **`payments/controller.ts::receipt`** — `const data = await service.getReceiptData(ctx(req), req.params.id!); const buf = await renderReceiptPdf(data); res.setHeader('content-type','application/pdf'); res.setHeader('content-disposition', \`attachment; filename="Receipt-\${rcpt}.pdf"\`); res.send(buf);`.
5. **`payments/routes.ts`** — export a new `paymentsRouter` (separate from the existing `invoicePaymentsRouter`); mount `GET /:id/receipt` with `requireTenant` + UUID param validate.
6. **`app.ts`** — `app.use("/payments", paymentsRouter)`.
7. **Test** `payment-receipt.test.ts`:
   - **AC1**: seed an invoice + 2 payments → `GET /invoices/:id/payments` returns 2 rows each with `paidAt`/`amountCents`/`method`. (Locks the existing PaymentsSection contract.)
   - **AC2**: seed a payment → `GET /payments/:id/receipt` → 200, `content-type: application/pdf`, body length > 1000 bytes, first 4 bytes are `%PDF`, `content-disposition` filename includes the short rcpt id.
   - cross-tenant `GET /payments/:id/receipt` → 404.
   - unknown id → 404.

**FE:**
1. **`useDownloadReceipt.ts`** — copy `useDownloadInvoicePdf.ts` shape: axios GET `/payments/:id/receipt` with `responseType:'blob'`, build a Blob URL, `<a>` click + revoke. Filename = `Receipt-<rcpt>.pdf` from the response's `content-disposition` (parse) or fallback to `Receipt-<short-id>.pdf`.
2. **`PaymentsSection.tsx`** — add a `Receipt` column at the end of the payments table; per-row outline button with `Download` icon → fires the download hook. Sonner toast on error; no toast on success (the file save is the visible feedback). Disable while pending.

## 5. Acceptance Verification
| AC | Proof |
|---|---|
| 1 | `payment-receipt.test.ts::2 payments → GET /invoices/:id/payments returns both with date/amount/method`. Manual: PaymentsSection table from 8.1+8.2 already renders this. |
| 2 | `payment-receipt.test.ts::GET /payments/:id/receipt → application/pdf, %PDF magic bytes, attachment disposition`. Manual: click "Receipt" button → file saves. |

## 6. Definition of Done
**BE:** `GET /payments/:id/receipt` returns a tenant-scoped PDF · React-PDF template re-uses the bundled NotoSans · 4 new tests + 2 ACs green · 258+ existing tests still green · ESLint + typecheck clean.
**FE:** "Receipt" button per payment row · auth-respecting blob download (no raw `<a href>`) · web typecheck clean.
**Ship:** Postman EPIC 8 + `Download payment receipt PDF` · PR linked to Jira `8.3`.

## 7. Notes / Decisions
- **AC1 is documentation, not code** — Story 8.1+8.2 already shipped the payments table on invoice detail. Adding a focused test here makes the contract explicit so a future PaymentsSection refactor can't quietly drop a column.
- **`GET /payments/:id/receipt` over `/invoices/:id/payments/:pid/receipt`** — flat URL is shorter, the FE already has `payment.id` in hand, and tenant scoping via `Payment.findFirst` is just as strict (the row carries `tenantId`). The nested path adds zero security; it's just verbose.
- **Receipt id = `RCPT-<first-8-of-payment-id>`** — payment.id is a UUID, ugly on a printed receipt. Truncating gives a 8-char hex token that's globally unique enough for a P1 audit trail. P2 swap: per-tenant sequential `RCPT-2026-NNNN` with a counter table mirroring `invoice_counters`.
- **Reuse the bundled NotoSans, don't copy** — `payments/pdf/template.tsx` imports the TTFs via relative path from `../../invoices/pdf/fonts/...`. Two copies = drift risk if we ever update the font (e.g., for ₹ glyph fixes). One source of truth.
- **`customerSnapshot` from the invoice, not the contact** — the invoice's snapshot is FROZEN at issue time (Story 4.x compliance choice). The receipt must show the same name/email/GSTIN that was on the invoice when paid; fetching the live contact would risk drift if the customer renamed their company between issue and payment.
- **No success toast on download** — the file save itself is the feedback. A toast would be noise. Failure toast only.
- **Receipt PDF is independent of invoice PDF** — different layouts, different audiences (an invoice is a bill; a receipt is a record of payment). Sharing one template would force conditional branches and bloat both. Two short files beat one long one.
