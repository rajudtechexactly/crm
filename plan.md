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

**Jira ID:** `8.4` · **Epic:** Payments · **Priority / Points:** `P1 | 3`
**Title:** Payment Reminders (Manual Trigger) — "Send Reminder" emails the customer with a Stripe payment link
**Description:** A "Send reminder" CTA on `<PaymentsSection>` (visible only when the invoice is unpaid: `status ∈ {SENT, OVERDUE}` and `balance > 0`) that calls a new `POST /invoices/:id/payment-reminder` endpoint. The endpoint generates a fresh Stripe Checkout Session (reusing the Story 8.2 helper), then enqueues a `payment-reminder` email via the existing transactional outbox — same delivery path as verify-email / reset-password / send-invoice. Each click sends a fresh email with a fresh Stripe link.
**Acceptance Criteria:**
- Given an unpaid invoice, When user clicks "Send Reminder", Then email is sent with a payment link.

---

## 2. Context Check
- **Deps:** 8.2 (Stripe checkout helper — reuse `createForInvoice` exactly). 4.4+4.6 (email outbox + templates registry — add one entry). 8.3 (`PaymentsSection` — add the button). 6.5 (existing IP-keyed limiter is the only spam guard in P1).
- **No new model or migration.** The reminder is just `Stripe checkout link generated → email outbox row inserted`. The outbox already exists.
- **Email template** `payment-reminder` (new): subject `Reminder: Invoice <number> — <formatted amount> due`. HTML mirrors the existing `send-invoice` shell — greeting with `customer.name`, line "This is a friendly reminder that invoice <number> for <formatted amount> is outstanding.", optional due-date line, primary button → `paymentUrl`, footer with tenant name. Plain-text fallback inline.
- **Endpoint behaviour:** `POST /invoices/:id/payment-reminder` (tenant-auth) →
  1. Load invoice scoped (404 cross-tenant). Pull `customerSnapshot.email`.
  2. If `customerSnapshot.email` missing → `422 NO_CUSTOMER_EMAIL` ("Set a customer email on the invoice before sending a reminder").
  3. If status is `DRAFT` or `CANCELLED` → `409 INVOICE_NOT_PAYABLE`. If balance ≤ 0 → `409 INVOICE_FULLY_PAID`.
  4. Delegate to `payments/stripe/checkout.createForInvoice(ctx, id)` — same code path as the in-app "Stripe payment link" button so reminders + interactive payments share one flow.
  5. `emailService().enqueue('payment-reminder', email, { customerName, invoiceNumber, formattedAmount, dueDate?, paymentUrl, tenantName })`. The outbox worker delivers within ~2s.
  6. Return `202 { queued: true }` — email isn't sent yet when we respond. 200-with-`sent:true` would lie.
- **No per-invoice cooldown server-side in P1** — sales workflows occasionally need to send two reminders in quick succession (customer says "didn't get the first one"). The IP-keyed limiter from 6.5 is the spam guard. FE adds a 5s "Sent ✓" UX cooldown to prevent fat-finger triple-clicks.
- **RBAC:** any authenticated user (matches the rest of the invoice surface).
- **FE:** add `<Send reminder>` outline button to `PaymentsSection`'s CTA row, gated on `(status==='SENT' || status==='OVERDUE') && balance > 0`. Sonner toast on success/error.
- **Out of scope:** automated reminder schedule (P3 cron), reminder history denorm (P2), in-app notifications (P3).

## 3. Files to Touch
| Layer | Path |
|---|---|
| API (modify) | `apps/api/src/shared/email/templates.ts` (+ `payment-reminder`) · `apps/api/src/modules/invoices/{service,controller,routes}.ts` (+ `sendPaymentReminder` method, `POST /:id/payment-reminder` route) |
| Tests | `apps/api/src/modules/invoices/invoice-payment-reminder.test.ts` (1 file, 6 cases) |
| FE (new) | `apps/web/src/features/invoices/api/useSendPaymentReminder.ts` |
| FE (modify) | `apps/web/src/features/invoices/components/PaymentsSection.tsx` (+ `Send reminder` button with 5s cooldown) |
| Postman | EPIC 8: `Send payment reminder email` |

## 4. Implementation Steps
**BE:**
1. **`shared/email/templates.ts`** — add `payment-reminder` entry. Subject: `Reminder: Invoice ${number} — ${formattedAmount} due`. HTML uses the same branded shell as `send-invoice`. Plain-text fallback contains the URL inline so any client renders it.
2. **`invoices/service.ts::sendPaymentReminder(ctx, id)`**:
   - Scoped `findFirst` (404 cross-tenant). Pull `customerSnapshot`, `currency`, `totalCents`, `paidCents`, `dueDate`, `status`, `number`.
   - Status guards: DRAFT/CANCELLED → 409 `INVOICE_NOT_PAYABLE`; balance ≤ 0 → 409 `INVOICE_FULLY_PAID`.
   - `email = (customerSnapshot as CustomerSnapshot).email`; missing → 422 `NO_CUSTOMER_EMAIL`.
   - `paymentUrl = await createForInvoice(ctx, id)` (`payments/stripe/checkout`). Inherits `STRIPE_NOT_CONFIGURED` (503) when keys are absent.
   - Non-scoped `tenant.findUnique({ where: { id: ctx.tenantId }, select: { name: true } })` for `tenantName`.
   - `emailService().enqueue('payment-reminder', email, { customerName: customerSnapshot.name, invoiceNumber: number, formattedAmount: formatRupees(balanceCents, currency), dueDate, paymentUrl, tenantName })`.
   - Return `{ queued: true as const }`.
3. **`invoices/controller.ts::sendPaymentReminder`** + **`routes.ts`**: `POST /:id/payment-reminder` with `requireTenant` + `validate(uuidIdParamSchema, "params")`. Respond `202` (not `200` — see §7).
4. **Tests** `invoice-payment-reminder.test.ts` (6 cases):
   - **AC**: SENT + balance>0 + customer.email + Stripe configured (mocked) → 202; one `email_outbox` row exists with `template='payment-reminder'`, `to=customer.email`, payload includes `paymentUrl` + `formattedAmount`.
   - DRAFT → 409 `INVOICE_NOT_PAYABLE`; outbox count unchanged.
   - CANCELLED → 409 `INVOICE_NOT_PAYABLE`.
   - PAID (balance=0) → 409 `INVOICE_FULLY_PAID`.
   - Missing customer.email → 422 `NO_CUSTOMER_EMAIL`.
   - Cross-tenant invoice id → 404.
   - Mock the Stripe SDK same way `payment-link-create.test.ts` does (`vi.mock('stripe')` returning a stub `checkout.sessions.create` + `_resetStripeForTest()` between tests).

**FE:**
1. **`useSendPaymentReminder(invoiceId)`** — `useMutation<{ queued: true }, ApiClientError, void>` POST. No cache invalidation (nothing changed; the email lands asynchronously via the outbox worker).
2. **`PaymentsSection.tsx`** — when `(status==='SENT' || status==='OVERDUE') && balance > 0`: render a `<Mail>`-icon outline `Send reminder` button alongside Record + Stripe-link. Local `useState` flips to "Sent ✓" for 5s after success. Sonner toast `Reminder sent to ${customerEmail}` on success. `NO_CUSTOMER_EMAIL` → friendly toast "Set a customer email on the invoice before sending a reminder."

## 5. Acceptance Verification
| AC | Proof |
|---|---|
| 1 | `invoice-payment-reminder.test.ts::SENT + balance>0 + email + Stripe configured → 202; email_outbox row written with template='payment-reminder', payload.paymentUrl set`. Manual: open SENT invoice → click "Send reminder" → check Mailtrap inbox for the reminder email containing the Stripe link. |

## 6. Definition of Done
**BE:** `POST /invoices/:id/payment-reminder` ships, delegates to the Stripe checkout helper (no duplicated Stripe code) · email outbox row written via existing emailService · `payment-reminder` template added to the registry · 6 new tests + AC green · 263+ existing tests still green · ESLint + typecheck clean.
**FE:** `Send reminder` button on PaymentsSection (gated on unpaid+balance>0) · 5s "Sent" cooldown · sonner toasts on success/error · web typecheck clean.
**Ship:** Postman EPIC 8 + `Send payment reminder email` · PR linked to Jira `8.4`.

## 7. Notes / Decisions
- **Reuse `createForInvoice`, don't generate a separate URL** — the reminder email's "Pay now" link is the SAME Stripe checkout the in-app button creates. One code path means reminder + in-app conversion produce identical `payments` rows on the webhook side. Less surface to test.
- **No per-invoice cooldown server-side in P1** — sales workflows occasionally need to send 2 reminders in quick succession. The IP-keyed limiter from 6.5 already protects against scripted abuse. Per-invoice throttle deserves real reminder-history data first; that's a P2 enhancement.
- **5-second FE cooldown is UX, not policy** — prevents the fat-finger triple-click; doesn't pretend to enforce a rule.
- **202 Accepted, not 200** — the email isn't sent yet when we respond; the outbox worker delivers within ~2s. 200-with-`sent:true` would lie. Existing send-invoice flow returns 200 because it's older; tightening that is a separate cleanup.
- **`NO_CUSTOMER_EMAIL` = 422, not 409** — semantically a missing required field on the invoice's snapshot, equivalent to a Zod validation failure. 409 would imply "state conflict on the resource" which isn't quite right.
- **Reminder history out of scope** — would need a `last_reminded_at` denorm OR a `reminders` table. Either is a real schema decision deserving its own story when the P3 automated-reminder cron needs to read it.
