# JIRA STORIES — CRM + Invoice SaaS

**Product:** Multi-tenant CRM + Invoice SaaS (Indian freelancers, agencies, SMBs)
**Stack:** Node.js (Express) · PostgreSQL · React · RabbitMQ · Docker · AWS
**Architecture Path:** Modular Monolith → Hybrid → Microservices

---

## Legend

- **Priority:** P0 (must-have / blocker), P1 (high), P2 (nice-to-have)
- **Story Points:** Fibonacci — 1, 2, 3, 5, 8, 13
- **AC Format:** Given / When / Then
- **No dependencies listed** — merged where tightly coupled; otherwise execution order (top → bottom) is implied.
- **Merged stories** preserve original IDs in the title (e.g., `Story 1.1 + 2.1`).

---

# PHASE 1 — MVP (First 10 Customers)

Scope: Auth · Multi-tenancy (basic) · CRM (Leads + Contacts) · Invoice (basic) · Admin Panel (basic) · Validation & Error Handling

---

## EPIC 1: Authentication

### Story 1.1 + 2.1 — User Signup with Tenant Bootstrap & Email Verification (✅ Done!)
**Description:** New users register with email + password + org name. The signup transaction creates a tenant row, the first user (auto-assigned `OWNER`), and sends an email verification link. Activation completes on click.
**Acceptance Criteria:**
- Given a new visitor on the signup page, When they submit valid email + password + org name, Then a `tenants` row (UUID) and a `users` row (linked via `tenant_id`) are created in one transaction, and a verification email is sent.
- Given an unverified user, When they try to log in, Then login is blocked with a "verify email" message.
- Given a valid verification token, When the user clicks the link, Then their account is activated.
- Given an expired verification token (>24h), When clicked, Then the request is rejected with a "request a new link" prompt.
**Priority:** P0
**Story Points:** 8

---

### Story 1.2 + 1.4 — Login / Logout / Token Refresh (✅ Done!)
**Description:** Full session lifecycle — login issues access (15min) + refresh (7d, httpOnly cookie); refresh endpoint rotates access; logout revokes refresh server-side and clears cookie.
**Acceptance Criteria:**
- Given valid credentials, When user logs in, Then access (15min) and refresh (7d) tokens are issued; refresh stored in `refresh_tokens` table.
- Given an expired access token + valid refresh, When `/auth/refresh` is called, Then a new access token is returned.
- Given invalid credentials, When user logs in, Then a generic "invalid credentials" error is returned (no user enumeration).
- Given a logged-in user, When they hit `/auth/logout`, Then the refresh token is invalidated in DB and the cookie is cleared.
- Given a revoked refresh token, When `/auth/refresh` is called, Then 401 is returned.
**Priority:** P0
**Story Points:** 8

---

### Story 1.3 — Forgot Password / Reset Flow (✅ Done!)
**Description:** Users request a password reset link and set a new password.
**Acceptance Criteria:**
- Given a registered email, When user submits "forgot password", Then a one-time reset token (1hr expiry) is emailed.
- Given a valid reset token, When user submits new password, Then password is hashed (bcrypt) and updated.
- Given an expired/invalid token, When user submits, Then request is rejected.
**Priority:** P0
**Story Points:** 3

---

### Story 1.5 — RBAC: Role & Permission Model (✅ Done!)
**Description:** Roles `OWNER`, `ADMIN`, `MEMBER` per tenant. Middleware enforces role on routes. Signup creator → `OWNER`.
**Acceptance Criteria:**
- Given a user with `MEMBER` role, When they call an `ADMIN`-only endpoint, Then 403 is returned.
- Given an `OWNER`, When they invite a user, Then role can be assigned at invite time.
- Given seed data, When a tenant is created, Then the creator is auto-assigned `OWNER`.
**Priority:** P0
**Story Points:** 5

---

### Story 1.6 — Invite Team Member (✅ Done!)
**Description:** OWNER/ADMIN invites users by email; invitee accepts to join tenant with assigned role.
**Acceptance Criteria:**
- Given an OWNER, When they submit email + role, Then an invite token is emailed.
- Given a valid invite token, When invitee signs up, Then they join the existing tenant (no new tenant created).
- Given an expired invite (>7d), When used, Then it is rejected.
**Priority:** P1
**Story Points:** 5

---

## EPIC 2: Multi-Tenancy

### Story 2.2 + 2.3 — Tenant Context Middleware + Scoped Repository Layer (✅ Done!)
**Description:** Express middleware extracts `tenant_id` from JWT and attaches to `req.context`. A `BaseTenantRepo` class auto-injects `WHERE tenant_id = $1` on every query. Together these are the foundation that prevents cross-tenant data leakage.
**Acceptance Criteria:**
- Given an authenticated request, When middleware runs, Then `req.context.tenantId` is populated.
- Given a request without a valid token, When middleware runs, Then 401 is returned (except public routes).
- Given a query in any tenant-scoped repo, When executed, Then `WHERE tenant_id = $1` is appended automatically.
- Given a developer bypassing the repo, When ESLint runs, Then a custom rule warns on raw `pool.query` of tenant tables.
- Given two tenants, When tenant A lists leads, Then tenant B's leads are NEVER returned (integration test asserts this).
**Priority:** P0
**Story Points:** 8

---

### Story 2.4 — Tenant Settings (Profile, Logo, GSTIN) (✅ Done!)
**Description:** OWNER edits tenant-level settings (org name, GSTIN, address, logo).
**Acceptance Criteria:**
- Given an OWNER, When they update GSTIN, Then format is validated (15 chars, regex).
- Given a logo upload, When file > 2MB or non-image, Then upload is rejected.
**Priority:** P1
**Story Points:** 3

---

## EPIC 3: CRM — Leads & Contacts (✅ Done!)

### Story 3.1 + 3.2 + 3.4 — Lead Management: CRUD + Search/Filter + Assignment
**Description:** Full lead management in one story — create/list/view/update/delete leads with status (`NEW`, `CONTACTED`, `QUALIFIED`, `LOST`), search by name/email/phone, filter by status/owner/date, and assign leads to team members. A usable lead module needs all three capabilities together.
**Acceptance Criteria:**
- Given an authenticated user, When they POST `/leads`, Then a lead is created and tied to current tenant.
- Given 100 leads, When user lists with `?page=2&limit=20`, Then a paginated response returns.
- Given an invalid status, When updating, Then 400 is returned.
- Given 1000 leads, When user searches "Rahul", Then matching leads return in <500ms.
- Given a filter `status=QUALIFIED&ownerId=X`, When applied, Then only matching leads return.
- Given an OWNER/ADMIN, When they assign a lead to a MEMBER, Then `assignee_id` is updated.
- Given a MEMBER, When viewing "My Leads", Then only their assigned leads show.
**Priority:** P0
**Story Points:** 13

---

### Story 3.3 — Contact CRUD (✅ Done!)
**Description:** Manage contacts (people attached to a company / lead). Optionally linked to leads.
**Acceptance Criteria:**
- Given a lead, When converted, Then a contact is auto-created.
- Given a contact, When edited, Then audit `updated_at` is set.
- Given duplicate email per tenant, When creating, Then a soft warning is shown.
**Priority:** P0
**Story Points:** 5

---

### Story 3.5 — Lead Activity Timeline (✅ Done!)
**Description:** Log notes/activities (calls, meetings, notes) on a lead.
**Acceptance Criteria:**
- Given a lead, When user adds a note, Then it appears chronologically in the timeline.
- Given an activity, When user deletes, Then soft delete (visible to ADMIN only).
**Priority:** P1
**Story Points:** 5

---

### Story 3.6 — CSV Import for Leads (✅ Done!)
**Description:** Bulk import leads from CSV (max 1000 rows).
**Acceptance Criteria:**
- Given a valid CSV, When uploaded, Then rows are inserted; invalid rows are reported.
- Given a CSV with >1000 rows, When uploaded, Then upload is rejected with a clear message.
**Priority:** P2
**Story Points:** 5

---

## EPIC 4: Invoice (Basic)

### Story 4.1 + 4.3 — Invoice CRUD with Tenant-Scoped Numbering (✅ Done!)
**Description:** Create/list/view/edit/delete invoices with line items, taxes, totals. Each invoice gets a sequential, tenant-scoped number `INV-YYYY-NNNN` generated atomically (DB sequence per tenant) so no duplicates can occur even under concurrent requests.
**Acceptance Criteria:**
- Given an invoice with 3 line items, When created, Then subtotal/tax/total are server-calculated and the invoice number is assigned.
- Given tenant A creates 3 invoices, When numbered, Then `INV-2026-0001`, `INV-2026-0002`, `INV-2026-0003`.
- Given concurrent requests, When generating, Then no duplicate numbers occur (DB-level sequence per tenant).
- Given a draft invoice, When edited, Then changes persist and the number is unchanged.
- Given a sent invoice, When edited, Then a warning is shown but allowed (with audit log).
**Priority:** P0
**Story Points:** 13

---

### Story 4.2 — GST Calculation (CGST/SGST/IGST) (✅ Done!)
**Description:** Auto-calculate CGST+SGST (intra-state) or IGST (inter-state) based on tenant + customer GSTIN state codes.
**Acceptance Criteria:**
- Given tenant in MH and customer in MH, When invoice generated, Then CGST 9% + SGST 9% applied.
- Given tenant in MH and customer in KA, When invoice generated, Then IGST 18% applied.
- Given customer with no GSTIN, When invoice generated, Then GST applied based on tenant state default.
**Priority:** P0
**Story Points:** 5

---

### Story 4.4 + 4.6 — Invoice PDF Generation & Email Sending (✅ Done!)
**Description:** Generate a downloadable invoice PDF (tenant logo, GSTIN, line items) and send it to the customer via email from a "Send" button. Sending flips the invoice from `DRAFT` to `SENT`.
**Acceptance Criteria:**
- Given an invoice, When user clicks "Download PDF", Then PDF is generated and streamed.
- Given a tenant logo configured, When the PDF is generated, Then the logo appears in the header.
- Given an invoice in `DRAFT`, When sent, Then status → `SENT`, PDF attached, customer emailed.
- Given send failure, When retried, Then status remains `DRAFT` and the user sees a clear error.
**Priority:** P0
**Story Points:** 8

---

### Story 4.5 — Invoice Status Lifecycle (✅ Done!)
**Description:** Statuses: `DRAFT`, `SENT`, `PAID`, `OVERDUE`, `CANCELLED`. Cron marks overdue daily.
**Acceptance Criteria:**
- Given an invoice past due date and not paid, When the daily job runs, Then status → `OVERDUE`.
- Given a `CANCELLED` invoice, When viewed, Then it cannot be edited.
**Priority:** P1
**Story Points:** 3

---

## EPIC 5: Admin Panel (Basic)

### Story 5.1 + 5.2 + 5.3 — Admin Panel: Login + Tenant List/Detail + Suspend/Reactivate (✅ Done!)
**Description:** Platform super-admin realm separate from tenant users. Admins log in at `/admin`, see a paginated list of all tenants with plan + user count + last activity, open tenant detail (users, invoice count, lead count), and suspend/reactivate tenants. Ships as one panel — login alone has no user value, and suspend needs the list to be useful.
**Acceptance Criteria:**
- Given a platform admin, When logging in at `/admin`, Then they access the admin dashboard.
- Given a tenant user, When hitting `/admin/*`, Then 403 is returned.
- Given 50 tenants, When admin lists, Then a paginated table renders.
- Given a tenant ID, When admin opens detail, Then user list, invoice count, lead count are shown.
- Given a suspended tenant, When any of its users logs in, Then 403 with "account suspended" is returned.
- Given a reactivated tenant, When users log in, Then login succeeds.
**Priority:** P0
**Story Points:** 13

---

## EPIC 6: System (Validation & Error Handling)

### Story 6.1 + 6.2 + 6.3 — API Foundation: Response Envelope + Global Error Handler + Input Validation (✅ Done!)
**Description:** The single foundational story that establishes how every endpoint shapes responses, surfaces errors, and validates input. Every other API story builds on this.
- **Envelope:** all responses follow `{ success, data, error, meta }`.
- **Error handler:** centralized middleware translates thrown `AppError` (and unknowns) into the envelope.
- **Validation:** every endpoint validates body/query/params via Zod (or Joi); failures throw `AppError('VALIDATION_ERROR', 400, ..., details)`.
**Acceptance Criteria:**
- Given any endpoint, When responding success, Then `{ success: true, data: {...} }` is returned.
- Given an error, When responded, Then `{ success: false, error: { code, message, details } }` is returned.
- Given a thrown `AppError`, When caught by middleware, Then HTTP status + envelope are returned.
- Given an unknown error in production, When caught, Then 500 with safe message; full stack logged.
- Given invalid email in signup, When submitted, Then 400 with `error.details = [{ field: 'email', message: '...' }]`.
- Given missing required fields, When submitted, Then 400 with all missing fields listed.
**Priority:** P0
**Story Points:** 8

---

### Story 6.4 — Structured Logging (Pino) (✅ Done!)
**Description:** JSON logs with request id, tenant id, user id; log levels by env.
**Acceptance Criteria:**
- Given any request, When processed, Then a log line includes `requestId, tenantId, userId, route, durationMs`.
- Given an error, When logged, Then the stack trace is included.
**Priority:** P1
**Story Points:** 3

---

### Story 6.5 — Rate Limiting & Basic Security Headers (✅ Done!)
**Description:** Rate-limit auth endpoints (5/min), apply Helmet, CORS allowlist.
**Acceptance Criteria:**
- Given >5 login attempts/min from same IP, When attempted, Then 429 returned.
- Given a request, When responded, Then security headers are present.
**Priority:** P1
**Story Points:** 3

---

# PHASE 2 — Growth Features (Weeks 5–6)

Scope: Deals Pipeline · Payments · Notifications (Email/SMS) · Validation & Error Handling refinements

---

## EPIC 7: CRM — Deals Pipeline

### Story 7.1 + 7.3 — Deal CRUD with Stage History & Win Probability (✅ Done!)
**Description:** Deals linked to contact/lead with stage, value, expected close date. Every stage transition is recorded in a history table; each stage has a configurable probability that drives weighted forecast.
**Acceptance Criteria:**
- Given a contact, When creating a deal, Then deal is linked.
- Given a deal, When listed, Then includes stage, value, owner, contact name.
- Given a deal moved between stages, When transitioned, Then a history row is inserted.
- Given a stage with `probability=70`, When deal is in that stage, Then weighted forecast = value × 0.7.
**Priority:** P0
**Story Points:** 8

---

### Story 7.2 — Kanban Board UI (✅ Done!)
**Description:** Drag-and-drop deals across stages (`PROSPECT`, `QUALIFIED`, `PROPOSAL`, `NEGOTIATION`, `WON`, `LOST`).
**Acceptance Criteria:**
- Given a deal in `PROSPECT`, When dragged to `QUALIFIED`, Then stage updates and persists.
- Given a deal moved to `WON`, When confirmed, Then `closed_at` timestamp set.
**Priority:** P0
**Story Points:** 8

---

### Story 7.4 — Convert Deal → Invoice (✅ Done!)
**Description:** From a `WON` deal, create a draft invoice prefilled with deal value/contact.
**Acceptance Criteria:**
- Given a `WON` deal, When user clicks "Create Invoice", Then a draft invoice opens prefilled.
**Priority:** P1
**Story Points:** 5

---

## EPIC 8: Payments

### Story 8.1 + 8.2 — Payment Recording (Manual + stripe Online) (✅ Done!)
**Description:** Single payment-recording pipeline. Manual entry covers cash/cheque/UPI/bank; stripe covers online — its webhook (HMAC-verified) feeds into the same pipeline. Both update `payments` rows and auto-flip invoice status to `PAID` when balance reaches zero.
**Acceptance Criteria:**
- Given an invoice, When manual payment is recorded, Then `amount_paid` updates and status flips to `PAID` if fully paid.
- Given a partial payment, When recorded, Then status remains `SENT` with the balance shown.
- Given an invoice, When the customer clicks the stripe payment link, Then the stripe checkout opens.
- Given a successful stripe webhook (signature verified), When received, Then a payment row is created via the same pipeline and the invoice status is updated.
- Given an invalid webhook signature, When received, Then 400 is returned and no payment is recorded.
**Priority:** P0
**Story Points:** 13

---

### Story 8.3 — Payment History & Receipts (✅ Done!)
**Description:** List all payments per invoice; downloadable receipt PDF.
**Acceptance Criteria:**
- Given an invoice with 2 payments, When viewed, Then both shown with date/amount/method.
- Given a payment, When user clicks "Receipt", Then PDF downloads.
**Priority:** P1
**Story Points:** 5

---

### Story 8.4 — Payment Reminders (Manual Trigger) (✅ Done!)
**Description:** "Send Reminder" button emails customer for unpaid invoice.
**Acceptance Criteria:**
- Given an unpaid invoice, When user clicks "Send Reminder", Then email is sent with a payment link.
**Priority:** P1
**Story Points:** 3

---

## EPIC 9: Notifications (Email + SMS)

### Story 9.1 + 9.2 — Email Service Abstraction + Templates (✅ Done!)
**Description:** `EmailService` interface with a SendGrid/SES adapter, plus the initial template set (verify, reset, invite, invoice-sent, reminder) using HBS or MJML. Service is unusable without templates, so they ship together.
**Acceptance Criteria:**
- Given a template name + payload, When called, Then the email is rendered + sent.
- Given send failure, When occurs, Then it is logged and a 500 returned (caller decides retry).
- Given the `invoice-sent` template, When rendered with an invoice payload, Then the HTML email is valid in Gmail and Outlook.
- Given each transactional template (verify, reset, invite, invoice-sent, reminder), When rendered, Then it passes a snapshot test.
**Priority:** P0
**Story Points:** 8

---

### Story 9.3 — SMS Service (MSG91 / Twilio) (✅ Done!)
**Description:** `SmsService` with India-first provider (MSG91); send templated SMS.
**Acceptance Criteria:**
- Given an Indian phone number, When SMS is sent, Then provider returns delivered status.
- Given a non-Indian number, When sent, Then a warning is logged but allowed (Twilio fallback).
**Priority:** P1
**Story Points:** 5

---

### Story 9.4 — In-App Notification Center (✅ Done!)
**Description:** Bell icon in UI shows unread notifications (polling every 30s in Phase 2; WS in Phase 3).
**Acceptance Criteria:**
- Given a new notification, When created server-side, Then it appears in the user's bell within 30s.
- Given a user clicks a notification, When opened, Then it is marked as read.
**Priority:** P1
**Story Points:** 5

---

### Story 9.5 — Notification Preferences per User (✅ Done!)
**Description:** User toggles email/SMS/in-app per event type.
**Acceptance Criteria:**
- Given a user disables email for "invoice paid", When the event fires, Then no email is sent (in-app still shown).
**Priority:** P2
**Story Points:** 3

---

## EPIC 10: System Refinements (Phase 2)

### Story 10.1 — Audit Log for Sensitive Actions (✅ Done!)
**Description:** Log who did what (user, action, entity, before/after) for invoices, payments, role changes.
**Acceptance Criteria:**
- Given an invoice is updated, When saved, Then an audit row is inserted with diff.
- Given an admin views the audit log, When filtered by user, Then matching entries are shown.
**Priority:** P1
**Story Points:** 5

---

### Story 10.2 — Soft Delete Across CRM Entities (✅ Done!)
**Description:** Replace hard delete with `deleted_at`; default queries exclude soft-deleted rows.
**Acceptance Criteria:**
- Given a deleted lead, When the list is queried, Then the lead is excluded.
- Given an admin "trash" view, When opened, Then soft-deleted items are shown with a restore option.
**Priority:** P2
**Story Points:** 5

---

# PHASE 3 — Advanced Features (Weeks 7–8)

Scope: Chat System · RabbitMQ · Event-Driven Notifications · Analytics Dashboard · Validation & Error Handling

---

## EPIC 11: RabbitMQ & Event Bus

### Story 11.1 + 11.2 + 11.3 — RabbitMQ Foundation: Connection + Publisher + Workers (Retry / DLQ) (✅ Done!)
**Description:** The full async backbone delivered as one infra story. Includes: dockerized RabbitMQ with resilient connection manager (auto-reconnect with backoff), an `EventPublisher` using the transactional outbox pattern (events written to `event_outbox` in same DB tx as state change; poller publishes to topic exchange `crm.events`), and a worker framework with per-consumer queues, retry queue (TTL=30s), and DLQ after 3 failed attempts. None of these three pieces is useful alone.
**Acceptance Criteria:**
- Given app boot, When connecting to RabbitMQ, Then connection is established and a channel pool is created.
- Given a connection drop, When it occurs, Then auto-reconnect runs with backoff (max 5 retries).
- Given an `InvoiceSent` event, When published, Then it uses routing key `invoice.sent` and a persistent message.
- Given a publish failure, When it occurs, Then the event remains in `event_outbox` for the poller to retry.
- Given a consumer that throws, When the message is processed, Then nack + retry up to 3 times, then route to DLQ.
- Given a DLQ message, When admin views, Then payload + last error are shown.
**Priority:** P0
**Story Points:** 13

---

### Story 11.4 — Migrate Email Sending to Async Worker (✅ Done!)
**Description:** All emails published as events; an `EmailWorker` handles delivery (decouples request latency).
**Acceptance Criteria:**
- Given an invoice send action, When triggered, Then HTTP returns 202 in <100ms; email is sent asynchronously.
**Priority:** P1
**Story Points:** 5

---

## EPIC 12: Chat System

### Story 12.1 + 12.2 — WebSocket Gateway + 1-on-1 Direct Messages / Group messages (✅ Done!)
**Description:** Authenticated Socket.IO gateway with per-tenant rooms, plus the first chat feature it supports — direct messages persisted in `messages`. The gateway is plumbing with no user value alone, so it ships together with DMs.
**Acceptance Criteria:**
- Given a logged-in user, When the WS connects with a JWT, Then they are joined to the `tenant:{id}` room.
- Given an invalid JWT, When the WS connects, Then the connection is refused.
- Given two users in the same tenant, When user A sends a DM to B, Then B receives it in real time and the message persists.
- Given B is offline, When the DM is sent, Then on B's reconnect the message appears in history.
**Priority:** P0
**Story Points:** 13

---

### Story 12.3 — Group Channels (✅ Done!)
**Description:** Create channels (e.g., #sales) with members; broadcast messages.
**Acceptance Criteria:**
- Given a channel with 5 members, When a user posts, Then all 5 receive the message.
- Given a non-member, When attempting to post, Then 403 is returned.
**Priority:** P1
**Story Points:** 8

---

### Story 12.4 — Read Receipts & Typing Indicators & sound with notification (✅ Done!)
**Description:** Show "seen" timestamps and "typing..." in real time. sound with notification when a new message arrived to the receiver end.
**Acceptance Criteria:**
- Given user B reads a message, When seen, Then user A sees "seen at HH:MM".
- Given user B starts typing, When the typing event fires, Then "typing..." shows for A within 500ms.
**Priority:** P2
**Story Points:** 5

---

### Story 12.5 — File Attachments in Chat and voice chat and emojis (✅ Done!)
**Description:** Upload images/PDFs; stored in CLOUDINARY, link shared in message.
**Acceptance Criteria:**
- Given a 5MB file, When uploaded, Then CLOUDINARY URL is returned and embedded in the message.
- Given a >10MB file, When uploaded, Then 413 is returned.
**Priority:** P2
**Story Points:** 5

---

## EPIC 13: Event-Driven Notifications

### Story 13.1 + 13.2 — Notification Worker + Real-Time WS Push (✅ Done!)
**Description:** A single notification consumer subscribes to all relevant domain events and fans out to email, SMS, in-app, and WebSocket channels per user preferences. The bell icon polling from Phase 2 is replaced with WS push (with polling fallback when WS is unavailable). Worker and push are one feature: the worker dispatches the WS event.
**Acceptance Criteria:**
- Given a `PaymentReceived` event, When consumed, Then email + in-app + WS notification are dispatched per user prefs.
- Given a notification is created, When the user is connected, Then the bell updates in <1s via WS.
- Given the WS is down, When the fallback is active, Then polling resumes every 30s.
**Priority:** P0
**Story Points:** 13

---

## EPIC 14: Analytics Dashboard

### Story 14.1 — Sales KPIs (MRR, Pipeline Value, Won/Lost) (✅ Done!)
**Description:** Dashboard cards showing key metrics scoped to tenant.
**Acceptance Criteria:**
- Given tenant data, When the dashboard is loaded, Then MRR, pipeline $, won deals (this month), lost deals are shown.
- Given a date range filter, When applied, Then numbers are recalculated.
**Priority:** P0
**Story Points:** 8

---

### Story 14.2 — Lead Funnel & Conversion Rates
**Description:** Visualize lead → contact → deal → won funnel.
**Acceptance Criteria:**
- Given last 30 days, When the funnel is rendered, Then counts + conversion % per stage are shown.
**Priority:** P1
**Story Points:** 5

---

### Story 14.3 — Invoice Aging Report
**Description:** 0–30 / 31–60 / 61–90 / 90+ days overdue buckets.
**Acceptance Criteria:**
- Given outstanding invoices, When the report is generated, Then bucketed totals are shown.
- Given a tenant, When export is clicked, Then a CSV downloads.
**Priority:** P1
**Story Points:** 5

---

### Story 14.4 — Materialized Views for Dashboard Performance
**Description:** Refresh nightly; query views instead of raw aggregates.
**Acceptance Criteria:**
- Given a dashboard load, When the query runs, Then the response is in <300ms.
- Given the nightly cron, When run, Then materialized views are refreshed.
**Priority:** P2
**Story Points:** 5

---

# PHASE 4 — Enterprise (Future)

Scope: Microservices · CRM Automation · Role Hierarchies · Performance Optimization · Validation & Error Handling

---

## EPIC 15: Microservices Decomposition

### Story 15.1 + 15.4 — Extract Auth Service Behind API Gateway
**Description:** Move auth to a standalone service and introduce an API gateway (Kong or nginx) at the same time. The gateway terminates TLS, validates JWTs (via JWKS from auth service), enforces rate limits, and routes to upstreams. These two ship together — extracting auth without a gateway leaves no clean place for cross-cutting concerns; a gateway without an extracted auth service has nothing to validate against.
**Acceptance Criteria:**
- Given a client request, When it hits the gateway, Then it is routed to the auth service for `/auth/*` and to the monolith for everything else.
- Given a JWT issued by the auth service, When other services validate it, Then a shared JWKS is used.
- Given an unauthenticated request to a protected route, When it hits the gateway, Then 401 is returned without reaching upstream.
**Priority:** P0
**Story Points:** 13

---

### Story 15.2 — Extract Invoice + Payment Service
**Description:** Separate billing bounded context with own DB.
**Acceptance Criteria:**
- Given an invoice action, When called, Then it is routed to the invoice service.
- Given a CRM service needing invoice data, When called, Then via REST/gRPC (no shared DB).
**Priority:** P0
**Story Points:** 13

---

### Story 15.3 — Extract Notification + Chat Service
**Description:** Real-time service horizontally scalable behind WS load balancer (sticky sessions / Redis adapter).
**Acceptance Criteria:**
- Given 3 chat service instances, When user A on inst-1 sends to user B on inst-3, Then it is delivered via Redis pub/sub.
**Priority:** P1
**Story Points:** 13

---

## EPIC 16: Advanced CRM Automation

### Story 16.1 — Workflow Builder (If/Then Rules)
**Description:** No-code: "When lead status = QUALIFIED, send email + assign to X".
**Acceptance Criteria:**
- Given a workflow, When the trigger condition is met, Then actions execute.
- Given a workflow with email action, When fires, Then a notification event is published.
**Priority:** P1
**Story Points:** 13

---

### Story 16.2 — Email Sequences (Drip Campaigns)
**Description:** Schedule multi-step email sequences for leads.
**Acceptance Criteria:**
- Given a sequence (D0, D3, D7), When a lead is enrolled, Then emails are sent on schedule.
- Given the lead replies, When detected, Then the sequence pauses.
**Priority:** P2
**Story Points:** 13

---

### Story 16.3 — Lead Scoring
**Description:** Score leads based on activities (email open, link click, form submit).
**Acceptance Criteria:**
- Given a lead with score >50, When the threshold is crossed, Then a "hot lead" event fires.
**Priority:** P2
**Story Points:** 8

---

## EPIC 17: Role Hierarchies & Advanced RBAC

### Story 17.1 + 17.2 + 17.3 — Advanced RBAC: Custom Roles + Hierarchies + Field-Level Permissions
**Description:** A unified upgrade of the basic role system: OWNERs define custom roles with granular permissions, organize users in a team/org tree where managers see reports' data, and apply field-level visibility rules (e.g., only OWNER sees deal value). All three pieces share the same permission-check pipeline and ship as one upgrade so the auth model stays coherent.
**Acceptance Criteria:**
- Given an OWNER, When they create a "Sales Lead" role with custom perms, Then it is assignable to users.
- Given a manager of team T, When they list deals, Then deals owned by team members are shown.
- Given a role without `deal.value` read perm, When the user opens a deal, Then the value field is hidden in both API response and UI.
**Priority:** P0
**Story Points:** 13

---

## EPIC 18: Performance & Scalability

### Story 18.1 — Read Replicas + Query Routing
**Description:** Heavy reads (dashboard, reports) → replica; writes → primary.
**Acceptance Criteria:**
- Given a SELECT for the dashboard, When executed, Then it is routed to a replica.
- Given a write, When executed, Then it is routed to the primary.
**Priority:** P0
**Story Points:** 8

---

### Story 18.2 — Redis Caching Layer
**Description:** Cache user permissions, tenant settings, dashboard aggregates.
**Acceptance Criteria:**
- Given a tenant settings fetch, When called twice, Then the second hit comes from Redis (<10ms).
- Given a settings update, When saved, Then the cache is invalidated.
**Priority:** P0
**Story Points:** 8

---

### Story 18.3 — Background Job Queue Optimization
**Description:** Per-tenant rate limiting in workers; priority queues for paid plans.
**Acceptance Criteria:**
- Given a tenant on free plan, When too many jobs are queued, Then they are throttled.
- Given a paid tenant job, When queued, Then it is processed before free-tier jobs.
**Priority:** P1
**Story Points:** 8

---

### Story 18.4 — DB Indexing & Slow Query Audit
**Description:** Add indexes for top 20 slow queries; enable `pg_stat_statements`.
**Acceptance Criteria:**
- Given a slow queries report, When indexes are applied, Then p95 latency drops 50%.
**Priority:** P0
**Story Points:** 5

---

## EPIC 19: System Hardening (Phase 4)

### Story 19.1 — Distributed Tracing (OpenTelemetry)
**Description:** Trace requests across services; export to Jaeger/Tempo.
**Acceptance Criteria:**
- Given a request crossing 3 services, When traced, Then the full span tree is visible in Jaeger.
**Priority:** P1
**Story Points:** 8

---

### Story 19.2 — Circuit Breaker on Inter-Service Calls
**Description:** Use opossum / resilient pattern to fail fast on downstream issues.
**Acceptance Criteria:**
- Given a downstream service is down, When the threshold is exceeded, Then the circuit opens; requests fail fast.
- Given the service recovers, When probed, Then the circuit closes.
**Priority:** P1
**Story Points:** 5

---

### Story 19.3 — Multi-Region DR Plan
**Description:** Documented runbook for region failover; daily encrypted backups to second region.
**Acceptance Criteria:**
- Given a region outage drill, When executed, Then the secondary region serves traffic in <30min.
**Priority:** P2
**Story Points:** 13

---

# APPENDIX

## A. Standard API Response Format

```json
// Success
{ "success": true, "data": { ... }, "meta": { "page": 1, "total": 50 } }

// Error
{
  "success": false,
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "Invalid request",
    "details": [{ "field": "email", "message": "Invalid format" }]
  }
}
```

## B. Multi-Tenancy Approach

- Single shared DB with `tenant_id` column on every business table
- Tenant context set in JWT → middleware → `req.context.tenantId`
- All repository methods auto-inject `WHERE tenant_id = $1`
- ESLint rule + integration tests prevent leakage
- Phase 4: optional schema-per-tenant for enterprise customers

## C. RabbitMQ (Phase 3+) Events

| Event | Routing Key | Consumers |
|---|---|---|
| LeadCreated | `crm.lead.created` | NotificationWorker, AnalyticsWorker |
| InvoiceSent | `invoice.sent` | EmailWorker, NotificationWorker |
| PaymentReceived | `payment.received` | InvoiceWorker, NotificationWorker |
| UserInvited | `auth.user.invited` | EmailWorker |

- Topic exchange `crm.events`
- Per-consumer queues with retry queue (TTL=30s) + DLQ
- Transactional outbox pattern for reliable publishing
