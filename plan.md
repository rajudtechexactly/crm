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

**Jira ID:** `9.3` · **Epic:** Notifications (Email + SMS) · **Priority / Points:** `P1 | 5`
**Title:** SMS Service (MSG91 / Twilio) — `SmsService` abstraction with India-first routing (MSG91 primary, Twilio fallback)
**Description:** `SmsService` with India-first provider (MSG91); send templated SMS.
**Acceptance Criteria:**
- Given an Indian phone number, When SMS is sent, Then provider returns delivered status.
- Given a non-Indian number, When sent, Then a warning is logged but allowed (Twilio fallback).

---

## 2. Context Check
- **No SMS code today.** `phone` columns exist on Lead and Contact (`schema.prisma:171, 201`); the `customerSnapshot` JSONB on Invoice may carry one but no consumer reads it. Goal of this story = ship the abstraction + provider routing + tests, NOT wire any business flow into SMS. Consumers (e.g., "send SMS reminder when invoice is sent") are separate stories.
- **Mirror the email architecture, don't reinvent it.** Story 9.1+9.2 established the pattern: `EmailService` (outbox writer) + `EmailTransport` (adapters, factory-selected) + `EmailWorker` (FOR UPDATE SKIP LOCKED poller, exponential backoff) + templates registry. SMS gets the same shape with one new wrinkle — provider routing inside the transport. Same pattern means callers eventually have one mental model: `xxxService().enqueue(template, to, payload)`.
- **Provider routing — `+91` prefix → MSG91, otherwise → Twilio with a warning log.** That's the AC2 behavior. Lives in a `RoutingSmsTransport` that holds a `Msg91Transport` + `TwilioTransport` and dispatches per-call. Routing is testable in isolation by injecting two stub transports — that's how AC1 + AC2 get pinned without hitting real provider HTTP.
- **Phone format = E.164.** Strict `^\+\d{6,15}$` regex at the service layer (throws `INVALID_PHONE` 400-equivalent — really an `AppError` since the only caller is internal in this story). No libphonenumber-js dep — a regex covers our needs and `+91` prefix routing is unambiguous. If we later need real validation for user-entered numbers, that's a separate dep decision tied to the form input.
- **Outbox: new `sms_outbox` table mirroring `email_outbox`.** Same columns (template, to, payload JSONB, attempts, max_attempts, status, last_error, next_attempt_at, sent_at, timestamps). Separate table — different content shape (no HTML, no attachments, max ~160 chars × N segments) and the worker logic differs slightly (no attachment handling). One migration `add_sms_outbox`.
- **Templates start with two: `invoice-sent`, `payment-reminder`.** The email side has 5 (verify, reset, invite, invoice-sent, payment-reminder); for SMS we ship just the two that map to "the customer needs to act on a thing" — verify/reset/invite are auth-flow emails where SMS doesn't add value (no MFA in P1 scope). Templates render to a single short string (subject/html/attachments don't apply). Variables interpolated via JS template literals, no special chars to escape.
- **MSG91 transport — Flow API via `fetch()`, no SDK.** MSG91's modern API is the Flow API (`https://control.msg91.com/api/v5/flow/`) — POST with `authkey` header, `template_id` body, and a `recipients[]` array of `{ mobiles: '91…', VAR1: 'value', VAR2: 'value' }`. Each of our two templates maps to a MSG91 `template_id` supplied via env var (DLT-registered template, see §7 for production note). Body construction is straightforward; tests stub `globalThis.fetch`.
- **Twilio transport — REST API via `fetch()`, no SDK.** `POST https://api.twilio.com/2010-04-01/Accounts/{Sid}/Messages.json` with HTTP Basic auth (`accountSid:authToken`), form-encoded body (`To`, `From`, `Body`). Twilio is OK with arbitrary text — no template registration required outside India. Tests stub `globalThis.fetch`.
- **Dev / test fallbacks.** `MemorySmsTransport` (test, captures every send for assertions) and `ConsoleSmsTransport` (dev fallback when MSG91/Twilio creds are absent — log the SMS instead of sending). The factory `smsTransport()` mirrors the email side: in test → memory, in dev with no creds → console, otherwise → `RoutingSmsTransport(msg91, twilio)`.
- **Worker bootstrapping.** `startSmsWorker()` mounted in `server.ts` next to the email worker, same 2s interval, same overlap guard. Process exit hooks the worker, same pattern.
- **AC1 "delivered status" interpretation.** The MSG91 + Twilio APIs are async — both return "queued" or "accepted" synchronously and post the actual delivery status via DLR webhooks. We don't wire DLR in this story (deferred to P3 with the email bounce/complaint webhooks). For AC1 we satisfy: `Msg91Transport.send()` resolves on a 2xx response and propagates the provider's message id. The `sms_outbox` row flips to `SENT`. End-to-end "delivered to handset" is a P3 webhook concern; documented in §7.
- **Out of scope:** consumer wiring (no business flow triggers SMS yet) · DLR webhooks · inbound SMS / replies · per-user SMS preferences · MFA-via-SMS · SMS rate limiting per-tenant (the existing IP limiter from 6.5 covers the abstraction's HTTP surface; there is none in this story).

## 3. Files to Touch
| Layer | Path |
|---|---|
| DB | `packages/db/prisma/schema.prisma` (+ `SmsOutbox` model) · `packages/db/prisma/migrations/<ts>_add_sms_outbox/migration.sql` |
| API (new) | `apps/api/src/shared/sms/SmsService.ts` (interface + `OutboxSmsService` impl + factory) |
| API (new) | `apps/api/src/shared/sms/SmsTransport.ts` (`SmsTransport` interface + `Msg91Transport` + `TwilioTransport` + `RoutingSmsTransport` + `MemorySmsTransport` + `ConsoleSmsTransport` + factory) |
| API (new) | `apps/api/src/shared/sms/SmsWorker.ts` (mirror of `EmailWorker.ts` minus attachments) |
| API (new) | `apps/api/src/shared/sms/templates.ts` (registry: `invoice-sent`, `payment-reminder`) |
| API (new) | `apps/api/src/shared/sms/sms-routing.test.ts` (AC1 + AC2 — routing assertions on `RoutingSmsTransport` with stub providers) |
| API (new) | `apps/api/src/shared/sms/templates.test.ts` (snapshot tests — 2 templates) |
| API (new) | `apps/api/src/shared/sms/sms-worker.test.ts` (mirror of `email-worker.test.ts` — outbox→SENT, retry on failure, FAILED on exhausted attempts) |
| API (new) | `apps/api/src/shared/sms/msg91-transport.test.ts` (fetch stubbed; verify URL, auth header, body shape) |
| API (new) | `apps/api/src/shared/sms/twilio-transport.test.ts` (fetch stubbed; verify URL, basic-auth header, form body) |
| API (modify) | `apps/api/src/shared/config.ts` (+ `sms.msg91.{authKey,templates}` and `sms.twilio.{accountSid,authToken,fromNumber}`) |
| API (modify) | `apps/api/src/server.ts` (start `SmsWorker` next to `EmailWorker`) |
| API (modify) | `apps/api/src/test/setup.ts` (+ `memorySmsTransport`, `drainSmsOutbox`, `sms_outbox` truncation) |
| Env | `.env.example` (add commented MSG91 + Twilio blocks) |
| Postman | (none — no HTTP surface in this story) |
| FE | (none — no FE surface in this story) |

## 4. Implementation Steps
**DB:**
1. **Schema** — add `SmsOutbox` model. Same shape as `EmailOutbox`: `id` uuid pk, `template` text, `toAddress` text (E.164 phone), `payload` jsonb, `attempts` int default 0, `maxAttempts` int default 5, `status` enum (`PENDING|SENT|FAILED`), `lastError` text?, `nextAttemptAt` timestamptz default `now()`, `sentAt` timestamptz?, `createdAt`/`updatedAt`. Reuse `EmailOutboxStatus` enum if Prisma/Postgres permits, else add `SmsOutboxStatus` (cheaper to copy than to refactor email).
2. **Migration** `<ts>_add_sms_outbox` — `CREATE TYPE sms_outbox_status AS ENUM (…)` (mirrors email enum) + `CREATE TABLE sms_outbox (…)` + index on `(status, next_attempt_at)` for the worker's polling query.

**BE:**
1. **`shared/sms/templates.ts`** — registry with two entries:
   - `invoice-sent`: `{ tenantName, invoiceNumber, totalFormatted, paymentUrl }` → `"${tenantName}: Invoice ${invoiceNumber} for ${totalFormatted}. Pay: ${paymentUrl}"` (~120 chars).
   - `payment-reminder`: `{ tenantName, invoiceNumber, formattedAmount, paymentUrl }` → `"Reminder from ${tenantName}: Invoice ${invoiceNumber} for ${formattedAmount} is due. Pay: ${paymentUrl}"`.
   - Each template is a `(payload) => string` function. Type-safe via `TemplateName` + `TemplatePayload<T>` exports (same shape as email).
2. **`shared/sms/SmsTransport.ts`**:
   - `interface SmsTransport { send(template, to, payload): Promise<{ providerId: string }> }`
   - `class Msg91Transport` — POST to `https://control.msg91.com/api/v5/flow/`, headers `{ authkey: env.sms.msg91.authKey, 'Content-Type': 'application/json' }`, body `{ template_id: env.sms.msg91.templates[template], short_url: '0', recipients: [{ mobiles: stripPlus(to), VAR1: ..., ... }] }`. Throws on non-2xx. Returns `{ providerId: response.request_id }`.
   - `class TwilioTransport` — POST to `https://api.twilio.com/2010-04-01/Accounts/${sid}/Messages.json`, basic auth `${sid}:${token}` base64, form-encoded body `To=${to}&From=${from}&Body=${rendered}`. Throws on non-2xx. Returns `{ providerId: response.sid }`.
   - `class RoutingSmsTransport(msg91, twilio)` — `to.startsWith('+91')` → msg91; else log `warn { to, length: to.length } "sms: non-Indian number, falling back to Twilio"` + twilio. Throws `INVALID_PHONE` if `!/^\+\d{6,15}$/.test(to)`.
   - `class MemorySmsTransport` — array of `{ template, to, payload, providerId }`. `shouldFail = false` flip for retry tests.
   - `class ConsoleSmsTransport` — `logger.info({ template, to, text }, '[DEV SMS] skipping provider — MSG91/Twilio creds not set')`.
   - `smsTransport()` factory: in test → memory · dev with no creds → console · otherwise → `RoutingSmsTransport`. `setSmsTransport(t)` swap point.
3. **`shared/sms/SmsService.ts`** — copy of `EmailService.ts` minus attachments. Top-of-file JSDoc explains "outbox absorbs retries" same way email does. `OutboxSmsService.enqueue(template, to, payload, opts?)` writes one `sms_outbox` row, returns `{ id }`. `setSmsService` swap point.
4. **`shared/sms/SmsWorker.ts`** — copy of `EmailWorker.ts` against `sms_outbox`. Same FOR UPDATE SKIP LOCKED claim, same 30s→1h backoff, same FAILED-on-exhausted. `processSmsOutboxBatch()` exported for tests. `startSmsWorker()` mounted in `server.ts`.
5. **`shared/config.ts`** — add `sms: { msg91: { authKey, templates: { invoiceSent, paymentReminder } }, twilio: { accountSid, authToken, fromNumber } }`. All optional strings (empty → console fallback).
6. **`server.ts`** — `if (!isTest) startSmsWorker()` next to the email worker line.
7. **`test/setup.ts`** — instantiate `memorySmsTransport`, `setSmsTransport(memorySmsTransport)` in `beforeAll`. Add `drainSmsOutbox()` exported helper. Add `db.smsOutbox.deleteMany()` to the truncation list. Reset `memorySmsTransport.sent.length = 0` + `shouldFail = false` in `beforeEach`.
8. **`.env.example`** — add block:
   ```
   # SMS — MSG91 (India primary). DLT-registered template IDs required in production.
   MSG91_AUTH_KEY=
   MSG91_TEMPLATE_INVOICE_SENT=
   MSG91_TEMPLATE_PAYMENT_REMINDER=
   # SMS — Twilio (international fallback for non-+91 numbers).
   TWILIO_ACCOUNT_SID=
   TWILIO_AUTH_TOKEN=
   TWILIO_FROM_NUMBER=
   ```

**Tests (5 new files, ~14 cases):**
1. **`sms-routing.test.ts`** (4 cases — covers AC1 + AC2):
   - **AC1**: `+91…` number → `Msg91Transport.send` called once, Twilio not called, returns provider id.
   - **AC2**: `+1415…` number → warning log captured (`logger.warn` spy or memory log), `TwilioTransport.send` called once, MSG91 not called, message still sent.
   - Invalid phone (`'+12'`, `'9876543210'`, `''`) → throws `INVALID_PHONE`, neither provider called.
   - Both providers stubbed with `{ send: vi.fn().mockResolvedValue({ providerId: 'x' }) }`.
2. **`templates.test.ts`** (2 cases) — inline snapshots for both templates with `<` `&` `"` in `tenantName` (defensive even though plain text — proves we don't accidentally inject HTML escaping later).
3. **`sms-worker.test.ts`** (4 cases) — mirror `email-worker.test.ts`:
   - Delivers PENDING rows and marks SENT.
   - Retry with backoff on transport failure (`shouldFail = true`).
   - Marks FAILED on exhausted attempts.
   - Ignores rows with future `nextAttemptAt`.
4. **`msg91-transport.test.ts`** (2 cases) — stub `globalThis.fetch`, assert:
   - URL = `https://control.msg91.com/api/v5/flow/`, `authkey` header set, body has `template_id` + `recipients[0].mobiles` (without `+`) + variables flattened from payload.
   - Non-2xx response → throws with status + body in message.
5. **`twilio-transport.test.ts`** (2 cases) — stub `globalThis.fetch`, assert:
   - URL contains the account sid, `Authorization: Basic <base64>` header, form body has `To` + `From` + `Body` (rendered text).
   - Non-2xx → throws.

**FE / Postman:** none.

## 5. Acceptance Verification
| AC | Proof |
|---|---|
| 1 — Indian number → MSG91 delivers | `sms-routing.test.ts::+91 → MSG91 only` proves the dispatch. `msg91-transport.test.ts::happy path` proves the actual HTTP call shape. End-to-end via worker: `sms-worker.test.ts::delivers PENDING rows and marks them SENT` chains outbox → transport → SENT. Manual: with real MSG91 creds in `.env`, hand-enqueue an outbox row for `+91XXXXX` and watch it land. |
| 2 — non-Indian → warning logged + Twilio fallback | `sms-routing.test.ts::+1415 → Twilio + warning` asserts the warn log + the Twilio call. `twilio-transport.test.ts::happy path` proves the HTTP call shape. |

## 6. Definition of Done
**DB:** `sms_outbox` table created via migration · enum + index in place.
**BE:** `SmsService` + `SmsTransport` + `SmsWorker` + templates ship · routing logic correct (`+91` → MSG91, else → Twilio with warning log) · worker mounted in `server.ts` · 14 new tests green · existing 275 still green; total 289 · ESLint + typecheck clean.
**FE:** unchanged.
**Ship:** `.env.example` documents all 6 SMS env vars · PR linked to Jira `9.3` · PR body lists which test pins which AC.

## 7. Notes / Decisions
- **Why mirror email exactly, not generalize.** A shared `OutboxService` could host both, but the content shapes diverge (HTML+attachments vs. plain text + provider-specific routing) and the worker logic for SMS adds the routing dispatch. Two parallel modules with the same shape is cheaper to read and modify than one abstraction with two if-branches everywhere.
- **Routing belongs in the transport, not the service.** `SmsService` shouldn't know there are two providers — that lets us swap in a provider-aware service later without rewriting all callers. `RoutingSmsTransport` is the seam.
- **No SDK for either provider.** Both expose simple HTTP APIs that `fetch()` handles in 30 lines. SDKs would double our dep weight (`twilio` is ~MB of generated code, MSG91 has no official Node SDK). Trade: we don't get retry/jitter helpers, but the worker already does that. We don't get DLR webhook registration helpers — but DLR is deferred to P3.
- **MSG91 needs DLT-registered templates in production.** TRAI requires every transactional SMS template to be pre-registered with the customer's DLT (Distributed Ledger Tech) entity. Each template gets an ID. We pass that ID via env var (`MSG91_TEMPLATE_INVOICE_SENT`, etc.) so dev/prod can use different IDs (or empty in dev → console fallback). This is a deployment / operations concern, not a code concern; document in the env block + README.
- **AC1 "delivered status" is provider-acknowledged delivery, not handset delivery.** True end-to-end "delivered to handset" requires DLR webhooks (deferred to P3, same as email bounce/complaint). For now, transport → SENT means "provider returned 2xx and a message id". Documented in the SmsTransport JSDoc.
- **Phone validation = strict E.164 regex.** `^\+\d{6,15}$`. Rejecting at the service layer (not the transport) keeps the error type consistent regardless of which provider would have been chosen. If we ever expose an HTTP endpoint that accepts user-entered phones, that endpoint adds Zod validation that calls into the same regex (or upgrades to libphonenumber-js if we need country-specific normalization).
- **Two templates only for now** — `invoice-sent` and `payment-reminder`. The email side has 5 because verify/reset/invite are email-flow-only (no SMS MFA in P1). Adding SMS templates is cheap when a consumer needs one; we don't pre-build.
- **No consumer wiring in this story.** The story acceptance is "send templated SMS"; it doesn't require any business flow to call `smsService().enqueue()`. Hooking SMS into invoice send / payment reminder happens in follow-up stories (likely "9.x — Send SMS alongside email when invoice is sent / reminder is triggered").
