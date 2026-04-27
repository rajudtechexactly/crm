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

**Jira ID:** `11.1 + 11.2 + 11.3` · **Epic:** RabbitMQ & Event Bus (Phase 3) · **Priority / Points:** `P0 | 13`
**Title:** RabbitMQ Foundation — Connection + Publisher (transactional outbox) + Workers (retry / DLQ), bundled
**Description:** The full async backbone delivered as one infra story. Includes: dockerized RabbitMQ with resilient connection manager (auto-reconnect with backoff), an `EventPublisher` using the transactional outbox pattern (events written to `event_outbox` in same DB tx as state change; poller publishes to topic exchange `crm.events`), and a worker framework with per-consumer queues, retry queue (TTL=30s), and DLQ after 3 failed attempts. None of these three pieces is useful alone.
**Acceptance Criteria:**
- AC1 — Given app boot, When connecting to RabbitMQ, Then connection is established and a channel pool is created.
- AC2 — Given a connection drop, When it occurs, Then auto-reconnect runs with backoff (max 5 retries).
- AC3 — Given an `InvoiceSent` event, When published, Then it uses routing key `invoice.sent` and a persistent message.
- AC4 — Given a publish failure, When it occurs, Then the event remains in `event_outbox` for the poller to retry.
- AC5 — Given a consumer that throws, When the message is processed, Then nack + retry up to 3 times, then route to DLQ.
- AC6 — Given a DLQ message, When admin views, Then payload + last error are shown.

---

## 2. Context Check
- **What exists going in.** Two outbox-shaped tables already live in the schema: `email_outbox` (Story 9.1) and `sms_outbox` (Story 9.3). Both use the exact pattern this story generalizes: caller writes a row inside a Prisma transaction; an in-process `setInterval` poller drains PENDING rows with `FOR UPDATE SKIP LOCKED`, increments attempts, calls a transport, and on failure either reschedules with exponential backoff or marks `FAILED` after `maxAttempts`. Both workers run via `startEmailWorker()` / `startSmsWorker()` from `server.ts` and stop on `SIGINT/SIGTERM`. **This story's job is to introduce a third durable channel — RabbitMQ — and leave the outbox pattern intact for the DB→broker hop, then layer real broker-side retry/DLQ on the consumer side.** Email/SMS outboxes are NOT migrated in this story (they keep working as-is).
- **Why outbox + RabbitMQ together, not one or the other.** Without the outbox, an `InvoiceSent` event fired after the `invoice.update({status: SENT})` commit can be lost if the broker is down at that millisecond — the business state changed, the event never went out, the world is inconsistent. Without RabbitMQ, fan-out to many consumers means N pollers reading one table with N coordination headaches. Outbox owns durability of the producer-side handoff (DB↔Node guarantees atomicity of "state change + event row written"); RabbitMQ owns broker-side fan-out, retry topology, and DLQ. The poller is the bridge: it reads `event_outbox` PENDING rows, publishes to the exchange, and on broker-publish-success marks the row PUBLISHED (AC4). On publish failure the row stays PENDING for the next tick (AC4 explicit).
- **Three pieces, intentionally one story.** Connection manager alone publishes nothing; `EventPublisher` alone has nowhere to send; consumers alone have nothing to consume. Splitting them produces three branches that can't be merged independently because each one's tests need the other two pieces present. Bundle is deliberate.
- **Library choice — `amqplib` (node-amqp 0-9-1).** Not `amqp-connection-manager` despite its built-in reconnect, because (a) we want a small surface area we fully understand for the connection lifecycle (AC2 spells out "max 5 retries with backoff" — that policy lives in OUR code so it stays auditable), (b) the connection-manager wrapper hides channel-pool details that we need to expose to tests, (c) `amqplib` is the upstream lib both wrappers build on, so we depend on the smaller dependency. Trade-off: ~50 lines of connection state machine in `RabbitConnection.ts` instead of a `new ChannelManager(url)`. Worth it.
- **Topology decision — one topic exchange `crm.events`, fan-out via routing keys.** Topic exchange (not direct, not headers) because routing keys naturally encode entity.action (`invoice.sent`, `invoice.paid`, `lead.created` later) and consumers bind queues with patterns (`invoice.*` for the invoice consumer, `#` for an audit-everything consumer eventually). Direct exchange means re-binding every time we add a routing key; headers exchange is overkill for this taxonomy. Persistent exchange + `deliveryMode: 2` (persistent messages) on every publish — AC3 names this explicitly. Mandatory flag stays off in P3 (no return-handler this story).
- **Per-consumer queue topology — three queues per consumer, not one shared bus.** Each consumer gets:
  1. **Main queue** `q.<consumer>.main` bound to `crm.events` with the consumer's routing-key patterns. Arguments: `x-dead-letter-exchange = crm.events.retry`, `x-dead-letter-routing-key = <same-routing-key>`. Durable, non-exclusive.
  2. **Retry queue** `q.<consumer>.retry` bound to a separate exchange `crm.events.retry`. Arguments: `x-message-ttl = 30000`, `x-dead-letter-exchange = crm.events`, `x-dead-letter-routing-key = q.<consumer>.main` — TTL expiry pushes the message back to the main queue. Pattern is the standard "delayed retry via DLX-with-TTL" trick.
  3. **DLQ** `q.<consumer>.dlq`, manually routed to (no auto-binding). After 3 failed attempts in main, the consumer publishes the message + the last-error metadata directly to the DLQ. Arguments: durable, non-exclusive, no TTL.
  - Why per-consumer queues, not a shared one: each consumer processes events at its own pace; one slow consumer (e.g., the future "send to webhook" one) must not back up the in-app notifications consumer. RabbitMQ binds queues to exchanges — multiple queues bound to the same routing key get independent copies. Standard pattern.
- **Retry counter lives in message headers, not in a DB column.** RabbitMQ doesn't have native delivery counts that survive nack-with-requeue; using `requeue: false` to push to retry, and a custom `x-attempts` header that we increment on each retry hop, gives us the count without a new DB column. After 3 fails, the consumer reads `x-attempts: 3`, publishes to DLQ with full envelope metadata, and acks the original. That ack is what closes the retry loop — no requeue spiral.
- **Connection manager — single shared connection, channel pool of 4 by default.** Per-channel reasoning: publisher uses 1 confirm-mode channel (so `publish()` returns a Promise that resolves only when the broker acks the message — required for AC4 "publish failure → row stays PENDING"); each consumer gets its own non-confirm channel (consumers don't need confirms; they ack the messages they process). Pool of 4 covers publisher + 2 starter consumers + 1 spare. Resizable via env later.
- **Connection lifecycle (AC1 + AC2):**
  - On boot: `RabbitConnection.connect()` opens a TCP connection, creates the channel pool, asserts the exchange + retry exchange (idempotent — safe to re-run on every boot). Returns a Promise that resolves when ready.
  - On the connection emitting `error` or `close` (RabbitMQ heartbeat fail, network blip, broker restart): mark connection `DISCONNECTED`, schedule reconnect after backoff (`1s → 2s → 4s → 8s → 16s`, max 5 attempts per AC2). Each attempt re-opens the connection + re-asserts topology + re-binds consumers (channel handles do NOT survive a reconnect — they must be recreated and consumers re-attached). After 5 failed attempts, log `error` and stop trying — operator must intervene. Boot does NOT crash the API on RabbitMQ-down (the outbox poller will keep accumulating events and drain them when the broker comes back); the API stays up because cancelling all CRM operations because the broker is down would couple the entire app to a piece of infra that's supposed to be loosely coupled.
  - On `SIGINT/SIGTERM`: stop publisher + cancel all consumers + close channels + close connection. The poller is paused before shutdown so we don't ack a message we already nack'd mid-tick.
- **`EventPublisher` API (AC3, AC4):**
  - **`publish(routingKey: string, payload: object, opts: { client?: PrismaClient | TxClient })`** — writes one row to `event_outbox` inside the caller's tx (or a fresh raw client if no `client` supplied), with `routing_key`, `payload`, `status: 'PENDING'`. Returns `{ id }` synchronously. The poller delivers later. **No direct broker call from this method** — that would defeat the outbox.
  - **`InvoicePublisher.invoiceSent(ctx, invoice, opts)`** — typed shim that calls `publish('invoice.sent', { tenantId, invoiceId, invoiceNumber, customerEmail, sentAt })`, with `opts.client = tx` (called from inside `invoices/service.ts::send`'s existing `$transaction`). The shim exists so callers don't pass raw routing-key strings around — a typo would silently route to the void. One typed method per event, all in `shared/events/publishers/`.
- **The poller (`EventOutboxPoller`):**
  - Same shape as `EmailWorker.processOutboxBatch`: select up to BATCH_SIZE rows `WHERE status='PENDING' AND next_attempt_at <= NOW()` with `FOR UPDATE SKIP LOCKED`, increment attempts, hand off to broker, mark PUBLISHED on confirm or PENDING-with-backoff on reject. Differences:
    - Broker hand-off uses confirm-channel `publish()` (returns a Promise that resolves on broker ack, rejects on nack/`drain`-error). Per AC3, `persistent: true` + `contentType: 'application/json'` + custom headers `{ 'x-event-id': row.id, 'x-tenant-id': payload.tenantId, 'x-attempts': '0' }`.
    - Backoff schedule for poller-side broker failures: 5s → 30s → 5m → 30m → 1h, max 12 attempts before marking `FAILED`. (Different schedule than email — broker outages are usually short; we want to drain backed-up events fast when it returns.)
    - On RabbitMQ disconnected (`RabbitConnection.isReady() === false`): poller skips this tick entirely; rows stay PENDING. AC4 satisfied without any per-row failure handling.
- **Consumer framework (`EventConsumer` base class):**
  - `EventConsumer<TPayload>({ name, bindings: string[], handler: (ev) => Promise<void> })`. On `start()`: assert `q.<name>.main` + `q.<name>.retry` + `q.<name>.dlq`, bind main to `crm.events` with each binding pattern, attach `consume()` with `noAck: false`.
  - Handler invocation: parse JSON, run `handler(ev)`. On success: `channel.ack(msg)`. On throw: read `x-attempts` header (default 0), increment; if `<3`, republish to `crm.events.retry` with the incremented header (TTL on the retry queue does the 30s wait, then DLX-routes back to main); if `>=3`, publish to `q.<name>.dlq` with `{ originalPayload, lastError: err.message, lastAttemptAt, consumer: name, routingKey }` and ack the original. (AC5 named exactly: nack + retry up to 3 + then DLQ — implemented via republish-to-retry-exchange so the 30s TTL wait is broker-managed, not Node-managed.)
  - Why republish vs `nack(requeue: true)`: requeueing puts the message back at the head of the same queue, which a fast-failing consumer will instantly redeliver — pure CPU burn. Routing through the retry queue with TTL gives us a real 30s gap for the underlying issue (DB blip, transient API failure) to resolve.
- **First real event + first real consumer wired in this story.**
  - Event: `invoice.sent` (matches AC3 by name). Producer call lives in `invoices/service.ts::send`, inside the `$transaction` block right next to the existing `auditService.record(..., tx)` call. Payload: `{ tenantId, invoiceId, invoiceNumber, customerEmail, sentAt: ISO8601 }`.
  - Consumer: `audit-events` consumer that subscribes to `invoice.*` and writes a row to `audit_log` (Story 10.1's table) with `action: 'SENT'`, `entityType: 'INVOICE'`, `entityId: invoiceId`. **Note:** the existing inline `auditService.record` call inside `invoices/service.ts::send` stays put — the consumer writes a SECOND audit row tagged `via: 'event'` in the `diff` JSON. This is intentional duplication during the migration window: it lets us prove the event bus delivers without removing the existing audit guarantee. A follow-up story removes the inline call and makes the consumer authoritative. Documented in §7.
  - Why one consumer + one event in this story: AC3 is the smoke test for the publisher; the consumer + DLQ + retry are AC5/AC6's smoke test. Without a real producer + consumer pair, AC3+AC5+AC6 can only be verified with a synthetic test. Wiring the audit consumer also gives us a concrete story for §6's manual smoke test.
- **DLQ admin view (AC6) — server-driven list, FE in `/admin/dlq`.**
  - Backend: `GET /admin/dlq` (PLATFORM-admin only — uses the existing `requirePlatform` guard, NOT the per-tenant `requireRole('ADMIN')`, because DLQ is cross-tenant infra). Query: pulls live messages from `q.<consumer>.dlq` for each registered consumer using a `channel.get(queue, { noAck: false })` loop until empty, parses the headers + body, returns `[{ consumer, eventId, routingKey, payload, lastError, lastAttemptAt, attempts }]`. Messages stay on the queue (we DON'T ack — admin viewing the DLQ doesn't drain it). Pagination is via `limit` query param; we read up to `limit` messages, then nack-with-requeue-true on each so they go back to the head of the DLQ.
  - **Why read-not-drain:** an operator browsing the DLQ shouldn't accidentally clear it. A separate `POST /admin/dlq/:consumer/:eventId/retry` endpoint (out of scope this story — explicit follow-up) would be the way to actually re-process a message. Today it's read-only.
  - FE: new page `apps/web/src/features/admin/pages/DlqListPage.tsx` under the platform-admin shell at `/admin/dlq`. Sidebar entry "Dead-letter queue" (rose accent, `AlertOctagon` icon), shown only when actor === 'platform'. Table: Consumer · Routing key · Event ID · Payload (truncated, click → modal with full JSON) · Last error (also click → modal) · Last attempt time. No restore action this story.
- **`event_outbox` schema:**
  ```prisma
  model EventOutbox {
    id            String      @id @default(uuid()) @db.Uuid
    routingKey    String      @map("routing_key")          // "invoice.sent"
    payload       Json
    status        EventOutboxStatus @default(PENDING)      // PENDING | PUBLISHED | FAILED
    attempts      Int         @default(0)
    maxAttempts   Int         @default(12) @map("max_attempts")
    lastError     String?     @map("last_error")
    nextAttemptAt DateTime    @default(now()) @map("next_attempt_at") @db.Timestamptz(6)
    publishedAt   DateTime?   @map("published_at") @db.Timestamptz(6)
    createdAt     DateTime    @default(now()) @map("created_at") @db.Timestamptz(6)
    updatedAt     DateTime    @updatedAt @map("updated_at") @db.Timestamptz(6)
    @@index([status, nextAttemptAt])
    @@map("event_outbox")
  }
  enum EventOutboxStatus { PENDING PUBLISHED FAILED }
  ```
  - **NOT tenant-scoped at the model level.** Cross-tenant infra; the poller runs in a synthetic global context (no tenant ALS), so adding `EventOutbox` to `TENANT_SCOPED_MODELS` would break the poller's reads. The `tenantId` lives inside `payload` for downstream filtering by consumers. Same reasoning as `EmailOutbox` / `SmsOutbox` — neither is tenant-scoped.
- **Docker — add `rabbitmq` service + `RABBITMQ_URL` env.** `docker-compose.yml` adds `rabbitmq:3-management-alpine` on ports `5672` (AMQP) + `15672` (management UI). Health check: `rabbitmq-diagnostics ping`. `.env.example` adds `RABBITMQ_URL=amqp://crm:crm@localhost:5672` + `RABBITMQ_PUBLISHER_CONFIRMS=true` + `RABBITMQ_RECONNECT_MAX_ATTEMPTS=5`. The mgmt UI is dev-only convenience (operator can poke at queues at `localhost:15672` — `crm/crm`).
- **Test strategy — unit tests for poller logic + connection state machine, integration tests with a real broker via `testcontainers`.** Pure unit tests for the retry-counter logic, backoff schedule, and DLQ envelope construction (no broker). `testcontainers/rabbitmq` for the broker-touching tests (publish flow, consumer ack/retry/DLQ flow, reconnect). Why testcontainers: stubbing `amqplib` for these tests would basically reimplement the broker, and the tests we'd write would prove only that our stub matches our code, not that the code works against a real broker. Cost: each test that spins a container runs ~5s. Worth it for the 6 tests that need real broker semantics.
- **Test isolation — fresh exchange + queue names per test file.** Tests use `crm.events.test.<random>` exchange names so parallel test files don't see each other's messages. Container is re-used across tests in one file; teardown deletes the exchange + queues.
- **Out of scope (explicit so this story doesn't sprawl):**
  - **Migrating email_outbox / sms_outbox to publish through this bus.** Both keep their existing in-process pollers + transports. Future story replaces their workers with consumers on `email.send` / `sms.send` events, but the change is mechanical and risky enough to deserve its own branch.
  - **Replacing the inline `auditService.record` calls in invoices/payments with consumer-only writes.** Documented in §7. The new consumer writes a parallel audit row tagged `via: 'event'` so we can compare and gain confidence before the cutover.
  - **Other producers** (`invoice.paid`, `payment.recorded`, `lead.assigned`, etc.). Schema accommodates them; producers are added per-story.
  - **Other consumers** (in-app notification fan-out, webhook delivery to tenants). Future stories.
  - **DLQ retry endpoint** (`POST /admin/dlq/:consumer/:eventId/retry`). Read-only this story.
  - **DLQ alerting** (Slack/email when DLQ depth > N). Operator-only via `localhost:15672` for now.
  - **Multi-broker / clustered RabbitMQ** — single-node only.
  - **Schema registry / Avro / Protobuf for events.** JSON payloads with no contract validation today. A consumer that crashes on bad payload routes to DLQ — that's our schema enforcement until we want more.
  - **Removing the old in-process workers** for any other reason.

## 3. Files to Touch
| Layer | Path |
|---|---|
| Infra | `docker-compose.yml` (+ rabbitmq service) · `apps/api/.env.example` (+ RABBITMQ_*) · `apps/api/package.json` (+ amqplib + @types/amqplib + testcontainers/rabbitmq dev) |
| DB | `packages/db/prisma/schema.prisma` (+ `EventOutbox` model + `EventOutboxStatus` enum) · `packages/db/prisma/migrations/<ts>_add_event_outbox/migration.sql` |
| API (new — broker plumbing) | `apps/api/src/shared/events/RabbitConnection.ts` · `apps/api/src/shared/events/topology.ts` (exchange + retry exchange + queue naming helpers) · `apps/api/src/shared/events/EventPublisher.ts` (writes to event_outbox) · `apps/api/src/shared/events/EventOutboxPoller.ts` (drains PENDING → broker) · `apps/api/src/shared/events/EventConsumer.ts` (base class with retry-via-republish + DLQ logic) |
| API (new — typed shims) | `apps/api/src/shared/events/publishers/InvoicePublisher.ts` (`invoiceSent(ctx, invoice, opts)`) · `apps/api/src/shared/events/types.ts` (typed payloads per routing key) |
| API (new — first real consumer) | `apps/api/src/modules/audit/event-consumer.ts` (subscribes `invoice.*`, writes `audit_log` row tagged `via: 'event'`) · `apps/api/src/modules/audit/event-consumer.test.ts` |
| API (new — DLQ admin) | `apps/api/src/modules/platform/dlq/{controller,routes,service}.ts` (lists DLQ messages across all registered consumers; PLATFORM-admin only) · `apps/api/src/modules/platform/dlq/dlq.test.ts` |
| API (modify) | `apps/api/src/server.ts` (boot order: connect rabbit → start poller → start consumers; reverse on shutdown) · `apps/api/src/app.ts` (mount `/admin/dlq` routes) · `apps/api/src/modules/invoices/service.ts::send` (call `InvoicePublisher.invoiceSent(ctx, invoice, { client: tx })` inside the existing `$transaction`) |
| API tests | `shared/events/RabbitConnection.test.ts` (connect / reconnect-with-backoff / max-attempts — testcontainers) · `shared/events/EventOutboxPoller.test.ts` (PENDING → PUBLISHED on success; stays PENDING on broker down + transient failure — testcontainers) · `shared/events/EventConsumer.test.ts` (success → ack; throw → retry × 3 → DLQ — testcontainers) · `shared/events/EventPublisher.test.ts` (writes outbox row inside tx; rolls back on tx rollback — pure unit) · `modules/invoices/invoice-send-publishes-event.test.ts` (sending invoice writes both audit row + event_outbox row in same tx) |
| FE (new) | `apps/web/src/features/admin/api/useDlqList.ts` · `apps/web/src/features/admin/pages/DlqListPage.tsx` · `apps/web/src/features/admin/components/DlqMessageModal.tsx` (full payload + last error pretty-printed) |
| FE (modify) | `apps/web/src/app/AdminSidebar.tsx` (or wherever the platform-admin shell renders nav — add "Dead-letter queue" entry, rose accent, `AlertOctagon`) · `apps/web/src/app/router.tsx` (add `/admin/dlq` route under platform-admin shell) |
| Shared types | `packages/shared-types/src/dlq.ts` (`DlqMessage` shape returned by the admin endpoint) |
| Postman | New folder `EPIC 11 — Events & DLQ` with `GET /admin/dlq` (platform auth) + a setup request that POSTs `/invoices/:id/send` to seed an event for the smoke flow |

## 4. Implementation Steps

**Infra:**
1. **`docker-compose.yml`** — add:
   ```yaml
   rabbitmq:
     image: rabbitmq:3-management-alpine
     restart: unless-stopped
     environment:
       RABBITMQ_DEFAULT_USER: crm
       RABBITMQ_DEFAULT_PASS: crm
     ports: ["5672:5672", "15672:15672"]
     healthcheck:
       test: ["CMD", "rabbitmq-diagnostics", "ping"]
       interval: 10s
       timeout: 5s
       retries: 10
   ```
2. **`apps/api/.env.example`** — append `RABBITMQ_URL=amqp://crm:crm@localhost:5672`, `RABBITMQ_PUBLISHER_CONFIRMS=true`, `RABBITMQ_RECONNECT_MAX_ATTEMPTS=5`. Mirror the keys in `apps/api/src/shared/config.ts` so they show up on the typed config object.
3. **`apps/api/package.json`** — add deps: `amqplib`, `@types/amqplib` (dev), `@testcontainers/rabbitmq` (dev). Run install at the workspace root.

**DB:**
1. **Schema** — add `EventOutboxStatus` enum (`PENDING | PUBLISHED | FAILED`) and the `EventOutbox` model exactly as in §2. Index on `(status, next_attempt_at)` for the poller's claim query.
2. **Migration** — `<ts>_add_event_outbox` — `CREATE TYPE` + `CREATE TABLE event_outbox (...)` + index. No FKs (cross-tenant infra).

**BE — connection layer:**
1. **`RabbitConnection.ts`** — singleton with explicit state machine `IDLE | CONNECTING | READY | RECONNECTING | STOPPED`. API:
   - `connect(): Promise<void>` — opens connection, asserts `crm.events` (topic, durable) + `crm.events.retry` (topic, durable), creates the channel pool (1 confirm-mode + N regular). Resolves once `READY`.
   - `getPublishChannel(): ConfirmChannel` (the confirm-mode one).
   - `getConsumerChannel(): Channel` (round-robin from the pool minus the publish channel).
   - `isReady(): boolean`.
   - `onReady(cb)` / `onClose(cb)` — listeners the poller / consumers use to pause and resume.
   - `close(): Promise<void>` — graceful: cancel consumers, close channels, close connection.
   - **Reconnect loop:** on connection `error`/`close` → state `RECONNECTING` → backoff `1s, 2s, 4s, 8s, 16s` (5 attempts per AC2). On each successful reconnect: re-assert topology, re-bind any registered consumers (the consumer base class re-registers itself via the `onReady` listener). On exhaustion: state `STOPPED`, `logger.error("rabbit reconnect exhausted; manual intervention required")`. Boot does NOT throw if the very first connect fails — same backoff applies; the API serves traffic with the poller paused.
2. **`topology.ts`** — pure helpers for queue naming (`mainQueueName(consumer)`, `retryQueueName(consumer)`, `dlqName(consumer)`) and exchange-assert helpers. One source of truth for the names so consumer + DLQ admin endpoint don't drift.

**BE — publisher + poller:**
1. **`EventPublisher.ts`** — `publish(routingKey, payload, opts)` writes `event_outbox` row via `opts.client ?? rawPrisma()`. Returns `{ id }`. Tiny — the durability magic is in the poller, not here.
2. **`InvoicePublisher.ts`** — typed shim: `invoiceSent(ctx, invoice, opts)` builds the payload object and calls `EventPublisher.publish('invoice.sent', payload, opts)`. Future events get sibling methods (`invoicePaid`, etc., out of scope here).
3. **`EventOutboxPoller.ts`** — same shape as `EmailWorker.processOutboxBatch`:
   ```ts
   if (!RabbitConnection.isReady()) return; // AC4: rows stay PENDING
   const claimed = await db.$transaction(async tx => { /* SELECT ... FOR UPDATE SKIP LOCKED + bump attempts */ });
   for (const row of claimed) {
     try {
       await publishChannel.publish(
         "crm.events", row.routing_key, Buffer.from(JSON.stringify(row.payload)),
         { persistent: true, contentType: "application/json", headers: { "x-event-id": row.id, "x-attempts": "0" } }
       );
       await waitForConfirms(); // ConfirmChannel
       await db.eventOutbox.update({ where: { id: row.id }, data: { status: 'PUBLISHED', publishedAt: new Date() } });
     } catch (err) {
       /* leave PENDING with backoff, increment attempts; mark FAILED after maxAttempts */
     }
   }
   ```
   `start()`/`stop()` lifecycle mirrors the email worker exactly.

**BE — consumer framework:**
1. **`EventConsumer.ts`** — abstract base:
   ```ts
   class EventConsumer<T> {
     constructor(opts: { name: string; bindings: string[]; handler: (ev: ParsedEvent<T>) => Promise<void> }) {...}
     async start() {
       // assert main, retry, dlq queues with the right x-dead-letter-* args
       // bind main to crm.events with each binding
       // bind retry to crm.events.retry with q.<name>.main as routing key target
       // channel.consume(main, msg => this.handle(msg))
     }
     private async handle(msg) {
       const attempts = parseInt(msg.properties.headers?.['x-attempts'] ?? '0') + 1;
       try {
         await this.handler(parse(msg));
         channel.ack(msg);
       } catch (err) {
         if (attempts >= 3) {
           await publishToDlq({ payload, routingKey, lastError: err.message, attempts });
           channel.ack(msg);  // remove from main
         } else {
           await channel.publish('crm.events.retry', msg.fields.routingKey, msg.content,
             { persistent: true, headers: { ...msg.properties.headers, 'x-attempts': String(attempts) } });
           channel.ack(msg);
         }
       }
     }
   }
   ```
   The TTL on `q.<name>.retry` (30s) + DLX-back-to-main is what makes the retry "delayed" without any setTimeout in our code.
2. **Register the audit consumer in `server.ts`** — after `RabbitConnection.connect()`, instantiate `auditEventConsumer` (subscribed to `invoice.*`) and call `start()`. On shutdown, `stop()` it before closing connection.

**BE — invoice send wires the publisher:**
1. **`invoices/service.ts::send`** — inside the existing `$transaction(async (tx) => {...})`, alongside `auditService.record(..., tx)`, add:
   ```ts
   await invoicePublisher.invoiceSent(ctx, { id: invoice.id, number: invoice.number, customerEmail, sentAt: new Date() }, { client: tx });
   ```
   Atomicity: if the outbox row write fails, the whole tx rolls back, the invoice stays DRAFT, the email isn't enqueued — exact semantics we want.

**BE — DLQ admin endpoint:**
1. **`platform/dlq/service.ts`** — `listAllDlqs(limit = 50)`: iterate the registered consumer names, call `channel.get(dlqName(name), { noAck: true })` until empty or limit reached, parse `{ routingKey, payload, headers: { 'x-event-id', 'x-attempts' }, properties.headers['x-last-error'] }` (the consumer base class adds `x-last-error` when routing to DLQ), build `DlqMessage`. **`noAck: true` for the read** — we don't want admin's read to put a redelivery counter on the message; the message stays on the queue because we never republish it back. Re-evaluating: `channel.get` with `noAck: true` actually DELETES the message from the queue immediately. To preserve the queue, use `noAck: false` + `nack(deliveryTag, false, true)` (requeue=true) on each message after parsing. Documented inline.
2. **`controller.ts`** — `requirePlatform` guard, calls service, returns the array.
3. **`routes.ts`** — mounts at `/admin/dlq`. Wired in `app.ts`.

**FE:**
1. **`useDlqList.ts`** — `useQuery({ queryKey: ['admin', 'dlq', { limit }], queryFn: () => api.get<DlqMessage[]>('/admin/dlq', { params: { limit } }) })`. Refetch every 30s while the page is mounted (DLQ is dynamic; manual refresh button too).
2. **`DlqListPage.tsx`** — table with the columns from §2. Sticky header, monospace for routing key + event ID. Click row → opens `DlqMessageModal` with `<pre>{JSON.stringify(msg.payload, null, 2)}</pre>` and the last-error in a callout. Empty state ("No dead-lettered messages — your consumers are healthy") with a `CheckCircle2` icon. Skeleton on first load. Sonner error toast on fetch failure.
3. **`AdminSidebar.tsx`** + `router.tsx` — add the route + sidebar entry, gated behind `actor === 'platform'`.

**Tests:**
1. **`EventPublisher.test.ts`** (pure unit, no broker) — calling `publish` inside a tx writes one `event_outbox` row with the right routing key + payload; calling inside a tx that throws after the publish does NOT leave the row (AC4 reinforces transactional outbox).
2. **`RabbitConnection.test.ts`** (testcontainers) — start container, `connect()` resolves, `isReady()` true; stop container mid-test → reconnect loop fires; bring container back → `isReady()` true again; stop container and never restart → after 5 attempts, state is `STOPPED` and logged. (AC1 + AC2.)
3. **`EventOutboxPoller.test.ts`** (testcontainers) — write 3 PENDING rows → tick once → all 3 PUBLISHED with the right routing keys; bring broker down → tick → rows stay PENDING (AC4); bring broker up → next tick PUBLISHES.
4. **`EventConsumer.test.ts`** (testcontainers) — handler that always succeeds → message ack'd, queue empty; handler that always throws → after 3 retry hops (verified via `x-attempts` header monotonic increment) → message lands on DLQ with `x-last-error` header set; main queue empty (AC5).
5. **`invoice-send-publishes-event.test.ts`** (real DB, no broker — uses pure unit `EventPublisher`) — call `POST /invoices/:id/send` → query `event_outbox` → exactly one row exists with `routing_key = 'invoice.sent'` and the right payload (AC3).
6. **`dlq.test.ts`** (testcontainers) — pre-publish 2 messages directly to a test DLQ → `GET /admin/dlq` as platform admin → returns 2 entries with payload + lastError; non-platform user → 403 (AC6).

## 5. Acceptance Verification
| AC | Proof |
|---|---|
| 1 — connect on boot, channel pool created | `RabbitConnection.test.ts → "connect → READY + 4 channels in pool"`. Manual: `docker compose up rabbitmq`, start API, see `INFO rabbit connected pool=4` log. |
| 2 — auto-reconnect with backoff (max 5) | `RabbitConnection.test.ts → "stop broker, observe 5 reconnect attempts at 1/2/4/8/16s, then STOPPED"`. Manual: stop the rabbitmq container while the API is running, watch reconnect logs. |
| 3 — InvoiceSent uses routing key `invoice.sent` and persistent message | `invoice-send-publishes-event.test.ts → "event_outbox row has routing_key='invoice.sent'"` + `EventOutboxPoller.test.ts → "publish call uses persistent: true"` (asserted via the broker container's mgmt API after publish). Manual: hit the rabbit mgmt UI at `localhost:15672`, see the `crm.events` exchange with the message logged after sending an invoice. |
| 4 — publish failure leaves row PENDING for poller retry | `EventOutboxPoller.test.ts → "broker down during tick → row stays PENDING with attempts incremented and next_attempt_at bumped"`. Manual: stop the broker, send an invoice, see the outbox row stays PENDING; bring broker back, see it flip to PUBLISHED on the next tick. |
| 5 — consumer that throws → nack + retry × 3 → DLQ | `EventConsumer.test.ts → "always-throwing handler ends with one DLQ message after 3 retry-queue hops"`. Manual: inject a temporary throw in the audit consumer, send an invoice, watch the message hop main → retry → main × 3 → DLQ in the rabbit mgmt UI. |
| 6 — admin views DLQ with payload + last error | `dlq.test.ts → "GET /admin/dlq returns payload + lastError for each DLQ row"` + frontend smoke (open `/admin/dlq` as platform admin, see the DLQ entries listed with click-to-expand). |

## 6. Definition of Done
**Infra:** `docker-compose.yml` includes `rabbitmq:3-management-alpine` healthchecked · `.env.example` documents the three RABBITMQ_* keys · `amqplib`, `@types/amqplib`, `@testcontainers/rabbitmq` installed at workspace root.
**DB:** `event_outbox` table + `EventOutboxStatus` enum migrated · `(status, next_attempt_at)` index · NOT in TENANT_SCOPED_MODELS (cross-tenant infra).
**BE:** `RabbitConnection` singleton with state machine + 5-attempt reconnect + topology re-assert on reconnect · `EventPublisher` writes outbox rows transactionally · `EventOutboxPoller` drains PENDING → broker via confirm channel, leaves PENDING on broker-down (AC4) · `EventConsumer` base class with retry-via-republish-to-retry-exchange-with-TTL + DLQ-after-3 (AC5) · audit consumer wired (subscribed `invoice.*`, writes audit_log tagged `via: 'event'`) · invoice send publishes `invoice.sent` event inside the existing tx (AC3) · `GET /admin/dlq` returns DLQ messages cross-consumer (AC6) · 6 new test files (~13 cases) green; existing test suites still green; ESLint + typecheck clean.
**FE:** `/admin/dlq` page (platform-admin only) with table + click-to-expand modal · 30s auto-refetch + manual refresh · sonner toasts for fetch errors · sidebar entry `Dead-letter queue` (rose accent, `AlertOctagon` icon) gated behind `actor === 'platform'` · empty + loading + error states · web typecheck clean.
**Ship:** Postman EPIC 11 folder with `GET /admin/dlq` (platform auth) + the seed-an-event helper request · README updated with one paragraph "Running with RabbitMQ" (mentions the mgmt UI URL + creds) · PR linked to Jira `11.1`/`11.2`/`11.3` (single PR, three Jira IDs in the description).

## 7. Notes / Decisions
- **Three Jira stories, one PR.** Splitting them produces three branches none of which can be merged independently — connection without a publisher publishes nothing; publisher without consumers fans out to a void; consumers without a connection don't subscribe. The story description says it explicitly ("None of these three pieces is useful alone"), so the bundle is the deliberate shape.
- **Outbox kept for the DB→broker hop, not removed.** The whole point of the outbox is that the business state change and the "event will be published" promise are atomic. RabbitMQ does NOT participate in the DB transaction; the outbox row is the bridge. Removing the outbox in favor of "publish straight from the service" would lose AC4 (any broker blip during a high-traffic period silently drops events). This pattern stays for the life of the system — it's the only way to get exactly-once-delivery-at-the-broker without distributed transactions.
- **Email + SMS outboxes NOT migrated this story.** They keep their in-process workers. Future story replaces both with `email.send` / `sms.send` events + dedicated consumers. The mechanical change is straightforward but the rollback risk during the cutover is real (these are user-facing channels), so it deserves its own branch + tests.
- **Audit consumer writes a parallel row, doesn't replace the inline call.** During the migration window, every invoice send writes BOTH the existing inline `auditService.record(..., tx)` row AND a new audit_log row from the event consumer (tagged in the diff JSON as `{ via: 'event' }`). This costs one extra row per send but lets us assert in production that the event-driven path produces equivalent audit data before we trust it as the only source of truth. Follow-up story removes the inline call.
- **`amqplib` over `amqp-connection-manager`.** Smaller surface area, reconnect policy stays in our code (auditable), no hidden channel-pool magic. Cost: ~50 lines of state machine in `RabbitConnection.ts`. Worth it.
- **Topic exchange + per-consumer queues.** Topic exchanges scale naturally as event types proliferate; per-consumer queues mean a slow consumer can't back up a fast one. Standard RabbitMQ pattern; no novelty here.
- **Retry via republish-to-retry-exchange + TTL, NOT via `nack(requeue: true)`.** Requeue puts the message at the head of the same queue — a fast-failing consumer instantly redelivers it, burning CPU. Routing through the retry exchange with a 30s TTL gives the underlying issue (DB blip, transient API failure) a real window to resolve.
- **Retry counter in headers (`x-attempts`), not in DB.** Avoids a per-message DB write per attempt. The header survives retry hops because we explicitly copy it on republish. After 3, we publish to DLQ + ack the original — the loop closes.
- **Confirm-mode channel for the publisher.** AC4 needs the poller to know whether the broker accepted the message; without confirms, `publish()` returns instantly and we'd mark rows PUBLISHED that the broker dropped on its way to disk. Confirms add ~1ms latency per publish — fine for our throughput (one event per business write, not per request).
- **Boot does NOT crash on rabbit-down.** Crashing the API because the broker is down couples the app to a piece of infra that's supposed to be loosely coupled. The poller pauses, rows accumulate as PENDING, business writes still succeed, and when the broker comes back the poller drains the backlog. This is the whole reliability story of the outbox pattern.
- **DLQ admin view is read-only this story.** Browsing the DLQ shouldn't accidentally drain it. A separate `POST /admin/dlq/:consumer/:eventId/retry` endpoint is the right shape for re-processing — explicit follow-up story so the read-write asymmetry doesn't hide.
- **Cross-tenant DLQ admin uses `requirePlatform`, not `requireRole('ADMIN')`.** DLQ messages span tenants (the `audit-events` consumer processes `invoice.sent` from every tenant). A per-tenant ADMIN should not see other tenants' event payloads. Platform admin is the right gate.
- **Test stack uses `@testcontainers/rabbitmq`.** Stubbing `amqplib` for these tests would basically reimplement the broker; the tests we'd write would prove only that our stub matches our code. ~5s per test that spins a container, but only 6 tests need it. Worth it.
- **No schema registry / Avro / Protobuf for events.** JSON, no contract validation. A consumer that crashes on a bad payload routes to DLQ — that IS the schema enforcement until we feel pain. Adding a registry is its own story (and probably its own service).
- **Single-node RabbitMQ.** Multi-node clustering is an ops decision, not an app-code one. We can scale later by changing the URL — no code change needed.
- **The `crm.events.retry` exchange is a topic exchange, not direct.** This is so the `q.<consumer>.retry` queues can bind with the same patterns as the consumer's main queue (`invoice.*`, etc.) — keeps the routing-key shape symmetric across the retry hop.
- **`event_outbox` is not tenant-scoped.** Same as `email_outbox` and `sms_outbox`: cross-tenant infra, the poller runs in a synthetic global context. Adding it to `TENANT_SCOPED_MODELS` would break the poller's reads. The `tenantId` lives inside `payload` for downstream filtering by consumers.
