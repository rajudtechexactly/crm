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

**Jira ID:** `11.4` · **Epic:** RabbitMQ & Event Bus (Phase 3) · **Priority / Points:** `P1 | 5`
**Title:** Migrate Email Sending to Async Worker — every email goes through the event bus; new `EmailConsumer` owns delivery
**Description:** All emails published as events; an `EmailWorker` (now an `EmailConsumer` on the bus) handles delivery so the request path no longer waits on SMTP.
**Acceptance Criteria:**
- AC1 — Given an invoice send action, When triggered, Then HTTP returns 202 in <100ms; email is sent asynchronously.

---

## 2. Context Check
- **What exists going in.** Story 9.1 already split email enqueue from delivery: every caller goes through `emailService().enqueue(template, to, payload, { client: tx, attachments? })` which writes one row to `email_outbox` inside the caller's tx. An in-process `EmailWorker` polls PENDING rows every 2s, claims with `FOR UPDATE SKIP LOCKED`, calls `emailTransport().send()`, and either marks SENT or reschedules with exponential backoff (30s → 1h, 5 attempts). Story 11.1+11.2+11.3 just landed the RabbitMQ event bus: `event_outbox` table, `EventOutboxPoller` (DB → broker via confirm channel), `EventConsumer` base class (per-consumer main/retry/DLQ topology, 30s broker-managed retry, 3 attempts → DLQ), and one wired consumer (`audit-events` on `invoice.*`). **This story replaces the in-process EmailWorker with an `EmailConsumer` on the bus**, so email delivery gains the same DLQ visibility, cross-process scalability, and operational surface as every other event.
- **What "migrate to async" means here.** Email is ALREADY async post-9.1 — the request returns after writing the outbox row, the worker delivers in the background, the caller never sees SMTP latency. So the user-visible "<100ms async" claim of AC1 is partly satisfied today. What this story actually changes is the **transport substrate**: the in-process polling loop on `email_outbox` becomes a RabbitMQ consumer subscribed to `email.send`. The producer-side API (`emailService().enqueue(...)`) doesn't change; what changes is what `enqueue()` writes to. This keeps every existing call site (invoice send, invoice paid, payment reminder, password reset, verify, invite, welcome) zero-touch.
- **Why migrate at all.** Three concrete wins: (1) **DLQ visibility** — failed deliveries land in `q.email-sender.dlq` and surface in the existing `/admin/dlq` view from 11.3, instead of becoming `email_outbox` rows with `status='FAILED'` that nobody monitors; (2) **fan-out** — once email is on the bus, an `email-archive` consumer (future) can subscribe to the same `email.send` routing key and persist sent message history without changes to the producer; (3) **scale** — multiple consumer instances can drain the same queue across processes/hosts, RabbitMQ's prefetch handles work-stealing automatically, no more `FOR UPDATE SKIP LOCKED` coordination dance.
- **Producer change — `OutboxEmailService.enqueue()` writes to `event_outbox` instead of `email_outbox`.** Same method signature, same `client: tx` opt for transactional atomicity, same return shape `{ id }`. Internally:
  ```ts
  await client.eventOutbox.create({
    data: {
      routingKey: "email.send",
      payload: { template, to, payload, attachments },
      maxAttempts: opts.maxAttempts ?? 5,
    },
  });
  ```
  The base64-encoded attachments ride on `payload.attachments` (same shape they used to ride on the email_outbox payload). No new schema, no new producer. The single source of truth for "this email was queued" moves from `email_outbox` to `event_outbox` row with `routing_key = 'email.send'`.
- **Consumer — new `EmailConsumer` (`apps/api/src/shared/email/EmailConsumer.ts`).** One consumer named `email-sender`, subscribed to routing key `email.send`. Handler:
  ```ts
  async handler(ev: EventEnvelope<EmailSendPayload>) {
    const { template, to, payload, attachments } = ev.payload;
    const decoded = decodeAttachments(attachments);  // base64 → Buffer
    await emailTransport().send(template, to, payload, decoded ? { attachments: decoded } : undefined);
  }
  ```
  Throws (SMTP error, rendering crash, network blip) flow through the EventConsumer base class: republished to `crm.events.retry` with 30s TTL, redelivered up to 3 times, then routed to `q.email-sender.dlq` with `x-last-error` header. Operator sees it on `/admin/dlq` and can investigate.
- **Why the new consumer is named `email-sender`, not `email`.** Topology has `q.<name>.main`, `q.<name>.retry`, `q.<name>.dlq`. A single-word `email` queue name reads worse than `email-sender` in DLQ alerts ("which queue?" vs "which sender?"). Future siblings would be `email-archive`, `email-bounces`, etc. — all start with `email-` for grouping in mgmt UI, none collide.
- **Old `EmailWorker` and `email_outbox` table — soft-retired this story, deleted next cycle.** Approach:
  - **Stop starting `EmailWorker` in `server.ts`** so no new in-process polling runs.
  - **Keep the worker code + the `email_outbox` table for one cycle** as a safety net — if the consumer breaks under load and we have to revert, we just re-enable `startEmailWorker()` and switch `OutboxEmailService.enqueue()` back to the old write target via an env flag (`EMAIL_USE_EVENT_BUS=false`). The flag defaults to `true`; flipping it to `false` is the rollback hatch.
  - Schema-wise, `email_outbox` stays. Migrating its existing PENDING rows isn't needed because in dev it's empty; in prod, on the day of cut-over, run the email worker once to drain residue then stop it.
  - **Follow-up story** removes the worker code, drops the table, and removes the env flag once the bus path has run for ~2 weeks without a regression.
- **AC1 deconstructed — "HTTP returns 202 in <100ms; email is sent asynchronously".**
  - **"Email is sent asynchronously"** — already true post-9.1 and reinforced here (delivery moves from in-process EmailWorker → bus consumer; either way, request path doesn't wait on SMTP).
  - **"HTTP returns 202"** — change `POST /invoices/:id/send` from 200 → 202. 202 = "Accepted, processing" is the more honest semantic when a side-effect is queued for async delivery. Body shape stays the same (the SENT invoice DTO) so the FE doesn't notice; FE axios interceptor accepts any 2xx. One-line change in the controller.
  - **"<100ms"** — this is the measurable bit. Today's invoice send path does `loadTenantBranding` + `renderInvoicePdf` (React-PDF, ~200–500ms for a typical invoice) + the tx (`emailService.enqueue` + `invoice.update` + `auditService.record` + `invoicePublisher.invoiceSent`). Render is the only slow step; everything else is sub-50ms. To hit <100ms strictly we'd need to **move PDF render off the request path into the consumer** — the consumer loads the invoice + tenant from DB and renders the PDF before calling the transport. This is the architecturally honest end state (state transition fast + immutable; rendering happens in the worker). Doing it now is in scope.
- **Pushing PDF render to the consumer — what changes.**
  - **Producer** (`invoices/service.ts::send`):
    - REMOVE the synchronous `renderInvoicePdf(invoice, tenant)` call.
    - REMOVE `loadTenantBranding(ctx.tenantId)` (needed only for render).
    - The `emailService().enqueue(...)` call drops the `attachments: [...pdfBuffer]` opt — no PDF bytes on the event.
    - The producer payload: `{ template: 'invoice-sent', to: customerEmail, payload: { invoiceNumber, customerName, totalFormatted, tenantName }, renderInvoicePdfId: invoice.id }`. The synthetic `renderInvoicePdfId` key tells the consumer "render PDF for this invoice and attach it before sending".
    - Returns 202 with the SENT invoice DTO (same body shape as today's 200).
    - Net: the request path becomes 4 fast DB writes + 1 202 response.
  - **Consumer** (`EmailConsumer`):
    - On receive, if `payload.renderInvoicePdfId` is set: call `loadInvoiceForRender(id)` (cross-tenant via `rawPrisma()`; the tenantId comes from the invoice row, not from ALS — there's no request context here), `loadTenantBranding(tenantId)`, `renderInvoicePdf(invoice, tenant)`, then call the transport with the rendered bytes as the attachment.
    - For non-invoice templates (welcome, reset, etc.), `renderInvoicePdfId` is absent; the consumer just calls the transport.
  - **Why an ID hook, not generic "render whatever":** keeps the consumer simple — it knows about exactly one render path (invoice). If a future template needs its own attachment generation (e.g., tax statement PDF), add another hook (`renderTaxStatementId: ...`). Avoids inventing a generic "renderer registry" without a second consumer of it.
  - **Failure mode:** if `renderInvoicePdf` throws in the consumer (e.g., bug in template, invoice deleted before render), the message hits the retry queue (3 × 30s) then the DLQ. Invoice stays SENT in the DB; customer doesn't get the email until ops investigates and either fixes the bug + retries or manually re-sends. **Trade-off** with today's behavior (render failure blocks DRAFT → SENT transition, caller sees the error sync): we lose synchronous error visibility but gain a non-blocking state transition + a real ops surface (DLQ) for render failures. Acceptable because invoices are immutable after SENT — render is reproducible; the DLQ payload has the invoice id so re-running is straightforward.
- **What about the other emails (welcome, reset, verify, invite, payment-reminder, invoice-paid)?** They all already use `emailService().enqueue(template, to, payload)` with no attachments, so they migrate transparently — same producer call, same consumer dispatches to transport, no template-specific code. Payment-reminder generates a Stripe checkout link (sync) before enqueue — that stays sync (it's not slow; <50ms typical Stripe call). The consumer just sends what's on the payload.
- **Test strategy — install a `SyncEmailService` in the test harness, keep test asserts unchanged.** The existing `drainEmailOutbox()` helper in `apps/api/src/test/setup.ts` is called by ~15 tests. After this story, no row goes to `email_outbox` so the helper becomes a no-op and those asserts (`memoryTransport.sent.length === 1`) would fail. Two options:
  - **(A) — replace `OutboxEmailService` with a `SyncEmailService` in `beforeAll`**: calls `emailTransport().send()` synchronously inside `enqueue()`. Tests don't change. Cost: we don't exercise the new event-bus path in those tests (they bypass the bus entirely). Coverage is preserved by a NEW dedicated `email-consumer.test.ts` that mocks the channel and asserts the consumer dispatches to the transport.
  - **(B) — make `drainEmailOutbox()` drain `event_outbox` + invoke the consumer's handler in-process**: tests get end-to-end coverage of the new path. Cost: extra plumbing in the test helper.
  - **Going with (A).** Reasons: (1) the existing 15 tests aren't testing the email infra — they're testing that "after action X, an email like Y is sent"; the SyncEmailService preserves that contract exactly, (2) the new EmailConsumer path is independently tested in its dedicated file (one focused test file > 15 incidental ones), (3) keeps the test setup tiny — a single `setEmailService(new SyncEmailService())` in `beforeAll`. Memory transport stays the source of truth for "what got sent".
- **`SyncEmailService` shape.** In `apps/api/src/shared/email/EmailService.ts` alongside `OutboxEmailService`:
  ```ts
  export class SyncEmailService implements EmailService {
    async enqueue<T extends TemplateName>(template, to, payload, opts) {
      const attachments = opts?.attachments?.map(a => ({
        filename: a.filename,
        contentType: a.contentType,
        content: Buffer.from(a.contentBase64, "base64"),
      }));
      await emailTransport().send(template, to, payload, attachments ? { attachments } : undefined);
      return { id: "sync" };
    }
  }
  ```
  Tests install it via `setEmailService(new SyncEmailService())` in `beforeAll`; production stays on the default `OutboxEmailService`.
- **Observability.** The audit log doesn't capture email sends (and shouldn't — too noisy). What we add:
  - `INFO email-sender: sent` log per delivery with `{ template, to (masked), eventId }`.
  - `WARN email-sender: send failed` on transport throw with `{ template, to (masked), attempts, err }`.
  - `ERROR email-sender: routed to DLQ` when the EventConsumer base class gives up (already logged by the base; consumer doesn't re-log).
  - Email addresses are masked (`b***@acme.test`) in info logs to avoid leaking PII into operational logs. Errors include the full address because operators need it to reproduce.
- **Out of scope:**
  - **SMS migration.** Same shape change, separate story. The `sms_outbox` + `SmsWorker` keep running.
  - **Removing `EmailWorker` code or dropping `email_outbox` table.** Soft-retired this cycle (worker not started, no new writes); cleanup story removes both after a stability window.
  - **Email-archive consumer / sent-message history.** Future story; the topology supports it (bind another queue to `email.send` in the registry).
  - **Generic render hook in the consumer.** One render path supported (invoice PDF via `renderInvoicePdfId`); add a second hook if/when a second template needs attachment generation.
  - **Per-tenant SMTP config.** All sends go through the single configured transport.
  - **Replacing the inline `auditService.record` in `invoices/service.ts::send` with the consumer-only audit row from 11.1+11.2+11.3.** Still parallel; that cleanup is its own story.
  - **Email rate limiting / per-tenant send budgets.** Out of scope; future story.
  - **Bounce handling / suppression list.** Future SES/SendGrid integration concern.

## 3. Files to Touch
| Layer | Path |
|---|---|
| API (modify) | `apps/api/src/shared/email/EmailService.ts` (`OutboxEmailService.enqueue` writes `event_outbox` row with `routing_key='email.send'`; expose `SyncEmailService` for tests) |
| API (new) | `apps/api/src/shared/email/EmailConsumer.ts` (`EventConsumer<EmailSendPayload>` named `email-sender`, subscribed to `email.send`; dispatches to `emailTransport().send()`; renders invoice PDF on-demand when `renderInvoicePdfId` is on the payload) |
| API (new) | `apps/api/src/shared/events/types.ts` extension (`EmailSendPayload` shape + `ROUTING_KEYS.EMAIL_SEND = "email.send"`) |
| API (modify) | `apps/api/src/modules/invoices/service.ts::send` (drop synchronous `renderInvoicePdf` + `loadTenantBranding`; the `emailService.enqueue` call sets `renderInvoicePdfId: invoice.id` instead of passing PDF bytes; controller returns 202) |
| API (modify) | `apps/api/src/modules/invoices/controller.ts::send` (status code 200 → 202) |
| API (modify) | `apps/api/src/server.ts` (drop `startEmailWorker()` from boot; add `emailEventConsumer.start()` after `auditEventConsumer.start()`; reverse on shutdown) |
| API (modify) | `apps/api/src/test/setup.ts` (`beforeAll` installs `setEmailService(new SyncEmailService())`; `drainEmailOutbox()` becomes a no-op stub kept for source-compat with existing tests) |
| API tests | `shared/email/email-consumer.test.ts` (mock channel; happy → ack + transport called, throw → republish-to-retry, 3rd throw → DLQ, invoice payload triggers render path) · `shared/email/email-service.test.ts` (`OutboxEmailService` writes event_outbox row with right routing key + payload + attachments base64) · `modules/invoices/invoice-send-202.test.ts` (POST returns 202; event_outbox row has `email.send` routing key with `renderInvoicePdfId` set; existing invoice-send happy-path tests stay green via SyncEmailService) |
| API (untouched) | `apps/api/src/shared/email/EmailWorker.ts` (kept for one-cycle rollback safety; not started); `email-worker.test.ts` (kept; runs unchanged because it instantiates the worker directly) |
| Postman | EPIC 11 — note `POST /invoices/:id/send` now returns 202 + add `event_outbox` shape note |

## 4. Implementation Steps

**BE — types:**
1. **`shared/events/types.ts`** — extend:
   ```ts
   export const ROUTING_KEYS = {
     INVOICE_SENT: "invoice.sent",
     EMAIL_SEND: "email.send",
   } as const;
   export interface EmailSendPayload {
     template: string;
     to: string;
     payload: Record<string, unknown>;
     attachments?: { filename: string; contentBase64: string; contentType: string }[];
     /** When set, the consumer renders the invoice PDF at delivery time. */
     renderInvoicePdfId?: string;
   }
   ```

**BE — producer (`EmailService.ts`):**
1. **`OutboxEmailService.enqueue`** — change the body to write to `event_outbox`:
   ```ts
   const row = await client.eventOutbox.create({
     data: {
       routingKey: "email.send",
       payload: {
         template, to,
         payload: enrichedPayload,
         attachments: opts.attachments ?? null,
         renderInvoicePdfId: opts.renderInvoicePdfId ?? null,
       },
       maxAttempts: opts.maxAttempts ?? 5,
     },
   });
   ```
   The `client` opt now needs `eventOutbox.create` instead of `emailOutbox.create` — adjust the `AnyClient` shape accordingly.
2. **Add `renderInvoicePdfId?: string` to `EnqueueOpts`** — used by invoice send to defer PDF generation to the consumer. Other callers don't set it; absent = no render.
3. **`SyncEmailService` class** — new class implementing the same interface, for tests:
   - `enqueue` decodes attachments + calls `emailTransport().send()` synchronously, returns `{ id: 'sync' }`. No event row written.
   - Exported alongside `OutboxEmailService` so tests can pick.

**BE — consumer (`shared/email/EmailConsumer.ts`):**
1. New file. Imports the `EventConsumer` base class + `emailTransport` + `renderInvoicePdf` + `loadTenantBranding` from `invoices/pdf` + `rawPrisma`.
2. Handler:
   ```ts
   async function handle(ev: EventEnvelope<EmailSendPayload>): Promise<void> {
     const { template, to, payload, attachments, renderInvoicePdfId } = ev.payload;
     let resolvedAttachments = attachments?.map(decodeOne);
     if (renderInvoicePdfId) {
       const invoice = await loadInvoiceForRender(renderInvoicePdfId);
       const tenant = await loadTenantBranding(invoice.tenantId);
       const pdf = await renderInvoicePdf(invoice, tenant);
       resolvedAttachments = [
         ...(resolvedAttachments ?? []),
         { filename: `${invoice.number}.pdf`, contentType: "application/pdf", content: pdf },
       ];
     }
     await emailTransport().send(
       template as TemplateName,
       to,
       payload as TemplatePayload<TemplateName>,
       resolvedAttachments ? { attachments: resolvedAttachments } : undefined,
     );
     logger.info({ template, to: maskEmail(to), eventId: ev.eventId }, "email-sender: sent");
   }
   export const emailEventConsumer = new EventConsumer<EmailSendPayload>({
     name: "email-sender",
     bindings: ["email.send"],
     handler: handle,
   });
   ```
3. **`loadInvoiceForRender(id)`** — small helper: cross-tenant `rawPrisma().invoice.findFirst({ where: { id }, include: <same INCLUDE the service uses> })`. Throws if not found (will route to DLQ).
4. **`maskEmail(s)`** — turn `foo@bar.test` into `f**@bar.test` for logs.

**BE — invoice service (`modules/invoices/service.ts::send`):**
1. **Drop synchronous PDF render.** Remove the `renderInvoicePdf(invoice, tenant)` call + the `loadTenantBranding` call that fed it.
2. **Update the `emailService().enqueue(...)` call** inside the `$transaction` — drop `attachments: [{...pdfBuffer}]`, add `renderInvoicePdfId: invoice.id`:
   ```ts
   await emailService().enqueue(
     "invoice-sent",
     customerEmail,
     {
       invoiceNumber: invoice.number,
       customerName: invoice.customerSnapshot.name,
       totalFormatted: formatRupees(invoice.totalCents, invoice.currency),
       tenantName: <derived from invoice.customerSnapshot or a cheap loadTenant — see step 3>,
     },
     { client: tx as never, renderInvoicePdfId: invoice.id },
   );
   ```
3. **`tenantName` for the email body** — currently comes from `loadTenantBranding(ctx.tenantId).name`. Either keep that one DB read in the producer (it's a fast `findUnique` — sub-10ms) or push it to the consumer too. **Keeping it in the producer** because (a) the email body needs the tenant name regardless of attachments, (b) one cheap query doesn't blow the <100ms budget, (c) it keeps the consumer simpler (consumer doesn't need to know about email body construction).
4. **Audit + invoicePublisher calls** — unchanged; both already inside the same tx.
5. The function returns the SENT invoice DTO; controller's status-code change does the 200 → 202 work.

**BE — controller (`modules/invoices/controller.ts::send`):**
1. Find the `send` controller and change its response code from 200 to 202. Body unchanged (`ok(res, dto)` becomes `accepted(res, dto)` if `accepted` exists in `shared/response.ts`, else use `res.status(202).json(...)` directly).

**BE — server boot (`server.ts`):**
1. **Remove** `startEmailWorker()` + the `import { startEmailWorker, stopEmailWorker } from ...EmailWorker.js`.
2. **Add** `import { emailEventConsumer } from "./shared/email/EmailConsumer.js";` and chain its start after the audit consumer:
   ```ts
   rabbitConnection.connect()
     .then(async () => {
       await auditEventConsumer.start();
       await emailEventConsumer.start();
     })
     .catch(...);
   ```
3. **On shutdown:** call `void emailEventConsumer.stop();` before `void rabbitConnection.close();`.

**BE — tests:**
1. **`test/setup.ts`** — in `beforeAll`, after `setEmailTransport(memoryTransport)`, add `setEmailService(new SyncEmailService())`. `drainEmailOutbox()` becomes:
   ```ts
   export async function drainEmailOutbox() {
     // Story 11.4 — emails now dispatched synchronously in tests via
     // SyncEmailService. Helper kept as a no-op for source-compat.
     return { processed: 0, sent: 0, retried: 0, failed: 0 };
   }
   ```
2. **`shared/email/email-service.test.ts`** (new) — instantiate `OutboxEmailService` directly (not via singleton; tests bypass the SyncEmailService swap). Assert that calling `enqueue('invoice-sent', 'to@x', {...}, { client: rawPrisma() })` writes one `event_outbox` row with `routing_key='email.send'`, payload includes `template`, `to`, the body, and any attachments base64-passed-through.
3. **`shared/email/email-consumer.test.ts`** (new) — same channel-mock pattern as `EventConsumer.test.ts`. Three cases:
   - happy: handler dispatches to `emailTransport()` (assert via memory transport).
   - render path: `renderInvoicePdfId` set on payload → consumer loads invoice + tenant + renders PDF; transport call includes the `application/pdf` attachment. Use a real test invoice in DB (the fixture pattern from `invoice-send.test.ts`).
   - failure: transport throws → message routed to retry; 3rd throw → DLQ.
4. **`modules/invoices/invoice-send-202.test.ts`** (new) — POST send returns 202 (not 200); body still has the SENT DTO; one `event_outbox` row exists with `routing_key='email.send'` and `payload.renderInvoicePdfId === invoice.id`. (The existing `invoice-send.test.ts` and `invoice-send-publishes-event.test.ts` adjust their status-code assertions from 200 → 202; SyncEmailService keeps the `memoryTransport.sent` asserts working.)
5. **Existing tests** — `invoice-send.test.ts` and any other test that does `expect(res.status).toBe(200)` on `/invoices/:id/send` flips to `202`. SyncEmailService keeps `memoryTransport.sent` asserts intact.

## 5. Acceptance Verification
| AC | Proof |
|---|---|
| 1 — invoice send returns 202 in <100ms; email is sent asynchronously | `invoice-send-202.test.ts → "POST /invoices/:id/send returns 202; event_outbox carries renderInvoicePdfId"` covers the status-code + async-queueing claim. Manual: hit `POST /invoices/:id/send` with the dev API + RabbitMQ running → response is 202, network tab shows <100ms. Watch the `email-sender: sent` log appear ~1–3s later (poller tick + consumer render + SMTP). DLQ stays empty. |

## 6. Definition of Done
**BE:** `OutboxEmailService.enqueue` writes `event_outbox` row with `routing_key='email.send'` (was: `email_outbox`); attachments preserved on the payload · `EmailConsumer` (`email-sender`) wired into boot, subscribed `email.send`, dispatches to `emailTransport()`; renders invoice PDF on-demand when `renderInvoicePdfId` is set · `invoices/service.ts::send` no longer renders PDF synchronously; producer just transitions DRAFT → SENT + writes `event_outbox` row + returns; controller returns 202 · old `EmailWorker` no longer started in `server.ts` (code + table left in place for one-cycle rollback) · `SyncEmailService` installed in test harness so existing `memoryTransport.sent` asserts keep working · 3 new test files (~7 cases) green; existing 353 still green (status-code asserts updated 200 → 202 where applicable); ESLint + typecheck clean.
**FE:** No changes — axios interceptor already accepts any 2xx; the SENT invoice DTO body is unchanged.
**Ship:** Postman EPIC 11 note for the new 202 status code · PR linked to Jira `11.4`.

## 7. Notes / Decisions
- **Producer interface unchanged.** `emailService().enqueue(template, to, payload, opts)` keeps the same shape so every existing call site is zero-touch. What changed is the substrate: `enqueue` writes an `event_outbox` row instead of an `email_outbox` row. This is the value of having put the abstraction in place in 9.1 — the migration is one method body change.
- **Old `EmailWorker` + `email_outbox` table soft-retired, not deleted.** One-cycle safety net: if the consumer regresses under load, set `EMAIL_USE_EVENT_BUS=false` (env flag — in scope; default true) and re-enable `startEmailWorker()` in `server.ts` to revert. Cleanup story removes worker + table after ~2 weeks of bus-only operation.
- **PDF render moves to the consumer.** Required to actually hit the "<100ms" half of AC1 — sync render is the bottleneck (~200–500ms). Trade-off: render failures now route to DLQ instead of returning sync to the caller. Acceptable because invoices are immutable after SENT, render is reproducible, and the DLQ admin from 11.3 gives ops a real surface to investigate.
- **Single render hook (`renderInvoicePdfId`), not a generic registry.** YAGNI: one template needs attachment generation today. Add a second hook (`renderTaxStatementId`, etc.) when a second template needs it. Building a generic renderer registry up front would solve a problem we don't yet have.
- **Status code 202 (not 200).** The body shape stays — controller still returns the SENT invoice DTO. 202 just signals "side-effect queued asynchronously" more honestly than 200. FE is unaffected because axios interceptor accepts any 2xx.
- **`tenantName` stays in the producer.** Loading the tenant for one display string in the email body is sub-10ms — well within the <100ms budget — and keeps the consumer ignorant of email-body construction. The expensive thing was PDF render, not tenant loading.
- **Consumer named `email-sender`, not `email`.** Future siblings (`email-archive`, `email-bounces`, etc.) all share the `email-` prefix for grouping in the rabbit mgmt UI; queue names like `q.email.dlq` would read worse than `q.email-sender.dlq` in DLQ alerts.
- **Tests use `SyncEmailService`, not real bus path.** The 15+ existing tests that assert "after action X, an email like Y is sent" aren't testing the email infra — they're testing producer behavior. Bypassing the bus in tests keeps those tests fast and unchanged. The new event-bus path gets dedicated coverage in `email-consumer.test.ts` (mocked channel) + `email-service.test.ts` (event_outbox row shape).
- **Email addresses masked in info logs.** Masked in success logs to keep PII out of operational logging; full address in error/DLQ contexts because operators need it to reproduce. `f***@acme.test` is enough for "did the right account get the email" debugging without leaving an exhaustive recipient list in tail-able logs.
- **No Audit log row for sends.** Email sends are too noisy for audit. The `event_outbox` row + the `email-sender: sent` log line are sufficient observability — the audit log is for security-relevant business actions (invoice cancel, role change, etc.), not infrastructure.
- **SMS not migrated.** Same shape change applies (writing to `event_outbox` with `sms.send` routing key + an `SmsConsumer`), but it's a separate story. The `sms_outbox` + `SmsWorker` keep running unchanged.
- **`EMAIL_USE_EVENT_BUS=true` default + flag.** The flag's only purpose is the rollback hatch. When true (default): `OutboxEmailService.enqueue` writes `event_outbox`. When false: writes `email_outbox` (old behavior); also gates whether `startEmailWorker()` runs in `server.ts`. The flag exists for one cycle, then gets removed alongside the worker code.
- **Render failure → DLQ → operator investigation.** New ops surface: a render bug today blocks invoice send (caller gets 500); after this story, send succeeds and the email lands in DLQ. The DLQ admin UI from 11.3 surfaces the payload + last error; from there ops can fix the bug, redeploy, and (once the DLQ retry endpoint exists in a future story) re-process the message. Today they'd manually `POST /invoices/:id/send` again after the fix — duplicate-send is fine because invoices are SENT-immutable and the customer just gets two copies, not a wrong one.
