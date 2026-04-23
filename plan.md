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

**Jira ID:** `8.1 + 8.2` · **Epic:** Payments · **Priority / Points:** `P0 | 13`
**Title:** Payment Recording — single pipeline for Manual + Stripe (HMAC-verified webhook)
**Description:** One write path for every payment, regardless of source. Tenant users record cash/cheque/UPI/bank manually via the invoice detail page; Stripe online payments flow in via a webhook whose signature is HMAC-verified before it touches the same `recordPayment(ctx, payload)` service. The service writes a `payments` row, bumps `invoices.paid_cents`, and atomically flips invoice status to `PAID` when the running total covers `total_cents`. Webhook idempotency via a unique `(external_provider, external_id)` index — Stripe retries are no-ops.
**Acceptance Criteria:**
- Given an invoice, When manual payment is recorded, Then `amount_paid` updates and status flips to `PAID` if fully paid.
- Given a partial payment, When recorded, Then status remains `SENT` with the balance shown.
- Given an invoice, When the customer clicks the Stripe payment link, Then the Stripe checkout opens.
- Given a successful Stripe webhook (signature verified), When received, Then a payment row is created via the same pipeline and the invoice status is updated.
- Given an invalid webhook signature, When received, Then 400 is returned and no payment is recorded.

---

## 2. Context Check
- **Deps:** 4.x (Invoice CRUD + status lifecycle + tenant-scoped numbering). 6.1+ (envelope + UUID-param schemas). 6.5 (Helmet/CORS — webhook will need to bypass CORS).
- **Migrations:** `add_payments` —
  - `payments` table: `id, tenant_id, invoice_id, amount_cents bigint, currency char(3), method enum('CASH','CHEQUE','UPI','BANK_TRANSFER','STRIPE'), status enum('SUCCEEDED','REFUNDED') default SUCCEEDED, external_provider text NULL, external_id text NULL, reference text NULL, note text NULL, paid_at timestamptz NOT NULL, recorded_by_user_id uuid NULL, created_at, updated_at`. Index `(tenant_id, invoice_id, paid_at DESC)`. **Partial unique index** `(external_provider, external_id) WHERE external_id IS NOT NULL` — webhook idempotency at the DB level.
  - `ALTER TABLE invoices ADD COLUMN paid_cents bigint NOT NULL DEFAULT 0` — denorm running total. Faster list queries (`WHERE paid_cents < total_cents` for unpaid filter) AND the auto-status-flip needs the post-write total inside the same tx anyway.
- **Env:** `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`. FE uses Stripe-hosted Checkout — no publishable key needed.
- **Stripe SDK:** add `stripe@^17` (TS-typed). Signature verification via `stripe.webhooks.constructEvent(rawBody, sig, secret)` — needs **raw bytes**, not parsed JSON.
- **Webhook route:** `POST /webhooks/stripe`, mounted with `express.raw({ type: 'application/json' })` BEFORE `express.json()`. PUBLIC — no `requireTenant`. Cross-tenant — handler reads `metadata.invoiceId` + `metadata.tenantId` from the event, looks up via `rawPrisma()`, then runs `recordPayment` inside `runInTenantContext({ tenantId, ... })` so the scoped extension fires correctly.
- **`recordPayment(ctx, input)` — single pipeline, both surfaces dispatch here:**
  1. Load invoice (scoped). Reject if `status ∉ {SENT, OVERDUE, PAID}` → `409 INVOICE_NOT_PAYABLE` (DRAFT/CANCELLED can't take payments).
  2. Insert payment. If `externalId` set: `INSERT … ON CONFLICT (external_provider, external_id) DO NOTHING RETURNING id` — second arrival no-ops. Skipped insert → return `{ alreadyApplied: true }`.
  3. `newPaid = invoice.paidCents + amountCents`. Update invoice: `paidCents = newPaid`, `status = newPaid >= totalCents ? 'PAID' : invoice.status`.
- **Payment-link:** `POST /invoices/:id/payment-link` (tenant-auth) → `stripe.checkout.sessions.create({ mode:'payment', line_items:[{ price_data:{ currency, unit_amount: balanceCents, product_data:{ name: invoice.number }}, quantity:1 }], metadata:{ invoiceId, tenantId }, success_url, cancel_url })`. Returns `{ url }`. Reject if `balance ≤ 0` → `409 INVOICE_FULLY_PAID`.
- **FE:** `<PaymentsSection>` block on `InvoiceFormPage` (only when status ∈ {SENT, OVERDUE, PAID}) showing balance + payments list + "Record payment" + "Generate payment link" CTAs. Existing status pill auto-reflects the flip.
- **Out of scope:** refunds (P2 — enum has REFUNDED for forward-compat, no writer), reconciliation CSV (P2), Razorpay/multi-provider (P3 — `external_provider` column is generic).

## 3. Files to Touch
| Layer | Path |
|---|---|
| DB | `packages/db/prisma/schema.prisma` (+ `Payment`, `PaymentMethod`, `PaymentStatus`; `Invoice.paidCents`) · `packages/db/prisma/migrations/<ts>_add_payments/migration.sql` |
| Shared | `packages/shared-types/src/payment.ts` (new) + `index.ts` re-export |
| API (new) | `apps/api/src/modules/payments/{service,controller,routes,schema}.ts` · `apps/api/src/modules/payments/stripe/{client,checkout,webhook}.ts` (Stripe-specific surface kept isolated) |
| API (modify) | `apps/api/src/shared/config.ts` (+ `stripe` keys + `successUrl`/`cancelUrl`) · `apps/api/src/shared/db.ts` (add `Payment` to `TENANT_SCOPED_MODELS`) · `apps/api/src/test/setup.ts` (truncate payments) · `apps/api/src/app.ts` (mount `/webhooks/stripe` raw BEFORE json; mount `/payments` + nested `/invoices/:id/payments` + `/invoices/:id/payment-link`) |
| Tests | `apps/api/src/modules/payments/{payment-record-manual,payment-list,payment-link-create,payment-stripe-webhook}.test.ts` (4 files, all 5 ACs) |
| FE (new) | `apps/web/src/features/invoices/api/{usePayments,useRecordPayment,usePaymentLink}.ts` · `apps/web/src/features/invoices/components/{PaymentsSection,RecordPaymentDialog}.tsx` |
| FE (modify) | `apps/web/src/features/invoices/pages/InvoiceFormPage.tsx` (+ `<PaymentsSection>` below the form when status ∈ {SENT, OVERDUE, PAID}) |
| Postman | EPIC 8 folder: 6 requests — `Record payment`, `List payments`, `Generate payment link`, `Stripe webhook (valid)`, `Stripe webhook (invalid sig)`, `Stripe webhook (duplicate event)` |

## 4. Implementation Steps
**BE:**
1. **Migration** — hand-write SQL: enums, `payments` table + indexes, partial unique index `(external_provider, external_id) WHERE external_id IS NOT NULL`, `ALTER TABLE invoices ADD COLUMN paid_cents bigint NOT NULL DEFAULT 0`. Apply to dev + `crm_test`. Update Prisma schema; `prisma generate`. Add `Payment` to `TENANT_SCOPED_MODELS` and to test-setup truncate list (BEFORE `invoice.deleteMany` because of FK).
2. **`shared-types/payment.ts`** — Zod `paymentRecordSchema { amountCents:int>0, method:enum, paidAt:isoDate, reference?, note? }`. DTOs: `PaymentDTO { id, invoiceId, amountCents (string), currency, method, status, externalProvider, externalId, reference, note, paidAt, recordedByUserId, createdAt }`. `amountCents` as STRING on the wire (BigInt-safety, matches deals).
3. **`payments/service.ts::recordPayment(ctx, input)`** — implements the §2 tx. Returns `{ payment: PaymentDTO, invoiceStatus, alreadyApplied: boolean }`.
4. **`payments/controller.ts` + `routes.ts`** — `POST /invoices/:id/payments` (manual), `GET /invoices/:id/payments` (list). Validate body/params via shared schemas + `uuidIdParamSchema`. Manual create defaults `status='SUCCEEDED'`, `recordedByUserId=ctx.userId`, `externalProvider/Id=null`.
5. **`payments/stripe/client.ts`** — lazy-init `Stripe(config.stripe.secretKey)`. If `STRIPE_SECRET_KEY` is empty, throw `STRIPE_NOT_CONFIGURED` from any caller — keeps tests hermetic and lets local dev work without Stripe keys.
6. **`payments/stripe/checkout.ts::createCheckoutSession(invoice, balanceCents)`** — calls Stripe SDK with `metadata:{ invoiceId, tenantId }`. Returns `session.url`. Wired by `POST /invoices/:id/payment-link` in routes.
7. **`payments/stripe/webhook.ts`**:
   - Read `stripe-signature` header. `event = stripe.webhooks.constructEvent(req.body /* Buffer from express.raw */, sig, config.stripe.webhookSecret)` — throws on bad sig → catch → 400 `INVALID_SIGNATURE`. **Zero rows written.**
   - `event.type === 'checkout.session.completed'`: pull `metadata.invoiceId/tenantId`, `payment_intent` (external id), `amount_total`. `rawPrisma().invoice.findUnique` to confirm. `runInTenantContext({ tenantId, userId: SYSTEM, role: 'OWNER' }, () => recordPayment({ ..., externalProvider:'stripe', externalId:payment_intent, recordedByUserId:null }))`.
   - Other event types: log + 200 (Stripe expects 2xx else retries forever).
8. **`app.ts`** wiring order — `requestId → accessLog → helmet → cors → POST /webhooks/stripe (express.raw) → express.json → routers → notFoundHandler → errorHandler`. Raw mount MUST come before json or signature verification fails on every request.
9. **`config.ts`** — `stripe: { secretKey, webhookSecret, successUrl: ${appUrl}/invoices/${id}?paid=1, cancelUrl: ${appUrl}/invoices/${id} }`.
10. **Tests** (4 files):
    - `payment-record-manual.test.ts`: full payment → status PAID, paidCents == totalCents (AC1); two partials sum to total → flip after 2nd, balance shown via `total - paid` (AC2); zero/negative amount → 400; DRAFT → 409 INVOICE_NOT_PAYABLE; CANCELLED → 409; cross-tenant → 404.
    - `payment-list.test.ts`: returns payments paidAt desc; cross-tenant invoice → 404.
    - `payment-link-create.test.ts`: `vi.mock('stripe')` returning `{ checkout:{ sessions:{ create: () => ({ url:'https://stripe.test/cs_xxx' }) }}}`; SENT invoice → 200 + url; DRAFT → 409; PAID (balance=0) → 409 INVOICE_FULLY_PAID.
    - `payment-stripe-webhook.test.ts`: build a `checkout.session.completed` event, sign with a known test secret via `stripe.webhooks.generateTestHeaderString` → POST raw body + sig → 200 + payment row exists + invoice flipped to PAID (AC3+AC4). Invalid sig → 400 INVALID_SIGNATURE + zero payment rows (AC5). Duplicate event (same `payment_intent`) → second POST 200, no second payment row (idempotency at DB level).

**FE:**
1. **`api/usePayments(invoiceId)`** — `GET /invoices/:id/payments`, 30s staleTime.
2. **`api/useRecordPayment(invoiceId)`** — `POST`, invalidates `['payments', invoiceId]` + `['invoices','detail',invoiceId]` + `['invoices','list']`.
3. **`api/usePaymentLink(invoiceId)`** — POST mutation; on success `window.open(url, '_blank')`.
4. **`PaymentsSection.tsx`** — balance card (`total - paid` formatted via existing `formatRupees`) + payments table (date, method, amount, reference) + two CTAs ("Record payment" outline; "Generate payment link" primary when balance > 0). Hidden for DRAFT/CANCELLED.
5. **`RecordPaymentDialog.tsx`** — form with amount (₹ → cents conversion), method select, paid-at date (default today), reference, note. Sonner toast on success + dialog close + cache invalidate.
6. **`InvoiceFormPage.tsx`** — render `<PaymentsSection invoice={existing} />` when `existing && existing.status !== 'DRAFT' && existing.status !== 'CANCELLED'`.

## 5. Acceptance Verification
| AC | Proof |
|---|---|
| 1 | `payment-record-manual.test.ts::full payment → invoice.status='PAID', paidCents=totalCents`. |
| 2 | `payment-record-manual.test.ts::partial → status stays SENT; balance = totalCents - paidCents > 0`. Manual: FE shows balance in PaymentsSection. |
| 3 | `payment-link-create.test.ts::SENT invoice → 200 + checkout url returned`. Manual: clicking the FE button opens Stripe-hosted page (test card `4242…`). |
| 4 | `payment-stripe-webhook.test.ts::valid checkout.session.completed → 200 + payment row + invoice status flipped`. |
| 5 | `payment-stripe-webhook.test.ts::invalid signature → 400 INVALID_SIGNATURE; zero payment rows`. |

## 6. Definition of Done
**BE:** payments table migrated to dev + `crm_test` · `paid_cents` denorm on invoices · `recordPayment` is the only write path · Stripe webhook signature-verified + DB-level idempotent · 4 new test files + 5 ACs green · 240+ existing tests still green · ESLint + typecheck clean.
**FE:** PaymentsSection + RecordPaymentDialog + payment-link button ship on invoice detail when status ∈ {SENT, OVERDUE, PAID} · sonner toasts on every async action · web typecheck clean.
**Ship:** Postman EPIC 8 folder (6 requests) · `.env.example` updated with the 2 Stripe keys (real keys NOT committed) · PR linked to Jira `8.1 + 8.2`.

## 7. Notes / Decisions
- **Single `recordPayment` pipeline, dispatched from two surfaces** — manual controller + webhook handler call the SAME service. Lets us add new providers (Razorpay P3) without duplicating status-flip / paidCents bump / idempotency logic.
- **Denormalised `invoices.paid_cents` over SUM-on-read** — list pages need `WHERE paid_cents < total_cents` cheaply. The status flip needs the post-write running total inside the same tx anyway. Drift is impossible because every payment write goes through `recordPayment`.
- **DB-level idempotency via partial unique index** — Stripe retries the webhook on any non-2xx (including transient timeouts). `ON CONFLICT DO NOTHING` makes the second arrival a no-op WITHOUT a race between concurrent retries. App-level dedup (check-then-insert) would race.
- **Stripe-hosted Checkout, not Stripe Elements** — Elements requires shipping the publishable key + handling 3DS / errors client-side. Hosted Checkout is one BE roundtrip + a redirect; one fewer thing to debug. Trade-off: less control over the payment-page styling.
- **Webhook bypasses CORS + auth + json parsing** — three separate gotchas. CORS doesn't apply (server-to-server). Auth: Stripe doesn't carry our bearer; the signature IS the auth. JSON parsing: `stripe.webhooks.constructEvent` needs raw bytes — any whitespace re-stringify breaks the HMAC.
- **`recordPayment` accepts `recordedByUserId: null`** — payments table column is nullable. UI shows "via Stripe" when null, "by &lt;user&gt;" otherwise. Avoids inventing a fake "Stripe System" user row.
- **Overpayment is allowed without error** — recording ₹110 against a ₹100 invoice (forex / fee adjustment) flips status to PAID and `paidCents > totalCents`. Refund flow (P2) handles the difference; rejecting would lose the money trail.
- **Refunds out of scope** — enum has `REFUNDED` for forward-compat; no endpoint writes it. Reversing the paidCents bump + recomputing status from scratch is its own story.
- **Stripe SDK lazy-init** — config gates so booting without `STRIPE_SECRET_KEY` doesn't crash. Manual payments still work; only Stripe routes throw `STRIPE_NOT_CONFIGURED`. Lets devs pull main without keys.

