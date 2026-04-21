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

**Jira ID:** `2.2 + 2.3` · **Epic:** Multi-Tenancy · **Priority / Points:** `P0 | 8`
**Title:** Tenant Context Middleware + Scoped Repository Layer
**Description:** Express middleware extracts `tenant_id` from JWT and attaches to `req.context`. A `BaseTenantRepo` class auto-injects `WHERE tenant_id = $1` on every query. Together these are the foundation that prevents cross-tenant data leakage.
**Acceptance Criteria:**
- Given an authenticated request, When middleware runs, Then `req.context.tenantId` is populated.
- Given a request without a valid token, When middleware runs, Then 401 is returned (except public routes).
- Given a query in any tenant-scoped repo, When executed, Then `WHERE tenant_id = $1` is appended automatically.
- Given a developer bypassing the repo, When ESLint runs, Then a custom rule warns on raw `pool.query` of tenant tables.
- Given two tenants, When tenant A lists leads, Then tenant B's leads are NEVER returned (integration test asserts this).

---

## 2. Context Check
- **Deps:** 1.2+1.4 done (`requireAuth` already sets `req.context = {userId, tenantId, role}`); 1.6 shipped the first tenant-scoped business table (`invites`).
- **Migrations:** none — all tenant-scoped tables already carry `tenant_id`.
- **Env:** none new.
- **New infra:** AsyncLocalStorage tenant context · `tenantContext` middleware · Prisma `$extends` that auto-injects `tenantId` on every query of scoped models · `BaseTenantRepo` helper class · ESLint rule warning on `$queryRaw`/`$executeRaw` outside an explicit escape-hatch file.
- **FE:** none — pure BE infra.

## 3. Files to Touch
| Layer | Path |
|---|---|
| DB | none |
| API | `apps/api/shared/tenantContext.ts` (AsyncLocalStorage) · `shared/middleware/tenantContext.ts` · `shared/db.ts` (extend Prisma client) · `shared/BaseTenantRepo.ts` · `shared/db-escape.ts` (opt-in raw-SQL escape hatch) |
| Tests | `apps/api/shared/tenant-isolation.test.ts` · existing `invite.test.ts` re-verified end-to-end |
| Lint | `apps/api/.eslintrc.cjs` (or `eslint.config.js`) · `tools/eslint-rules/no-raw-tenant-query.cjs` (or `no-restricted-syntax`-based guard) |
| FE | none |
| Postman | none |

## 4. Implementation Steps
**BE:**
1. `shared/tenantContext.ts`: `AsyncLocalStorage<{tenantId, userId, role}>`. Exports `runInTenantContext(ctx, fn)` and `getTenantContext()` (returns `null` when outside a request).
2. `shared/middleware/tenantContext.ts`: runs AFTER `requireAuth`; wraps `next()` in `als.run({tenantId, userId, role}, next)`. Export `requireTenant` = `[requireAuth, tenantContext]` composition for routes to reuse.
3. `shared/db.ts`: declare `TENANT_SCOPED_MODELS = ['invite', /* lead, contact, deal, invoice, … */]`. Apply `$extends({ query: { $allModels: { $allOperations: ({model, operation, args, query}) => … } } })` — if `model ∈ scoped` and context set: inject `args.where = { ...args.where, tenantId }` on reads/updates/deletes/count/aggregate, and `args.data = { ...args.data, tenantId }` on `create`. If context missing and model scoped → throw `AppError('TENANT_CONTEXT_MISSING', 500)`. `User` stays *out* of the list (login needs email-by-tenant-agnostic lookup).
4. `shared/BaseTenantRepo.ts`: generic helper class extending a Prisma delegate. Future `LeadRepo extends BaseTenantRepo<Prisma.LeadDelegate>`. Ships with `list`, `byId`, `create`, `update`, `remove` helpers that go through the extended client.
5. Refactor `UsersService.invite` + `AuthService.acceptInvite` / `getInviteInfo` to drop their explicit `tenantId` filters — the extension now handles it. Verify tests still pass.
6. `shared/db-escape.ts`: exports the **raw** Prisma client (pre-extension) for admin / cross-tenant ops (Story 5.x). Any file importing this must have a `// eslint-disable next-line local/no-raw-tenant-query` comment.
7. ESLint: `no-restricted-syntax` pattern blocking `MemberExpression[object.name=/^prisma/i][property.name=/^\$(query|execute)Raw/]` anywhere except `shared/db-escape.ts`. Add npm `lint` script.
8. Integration test `tenant-isolation.test.ts`: seed tenant A + tenant B, each with an `Invite` for same email. From inside `runInTenantContext(A)`, assert `prisma.invite.findMany()` returns only A's row. Repeat for `update`, `delete`, `count`. Also assert that querying without a context throws `TENANT_CONTEXT_MISSING`.

**FE:** none — this is pure BE infra, but the `req.context` it produces is what every future tenant-aware feature (leads/contacts/invoices) will consume.

## 5. Acceptance Verification
| AC | Proof |
|---|---|
| 1 | `requireRole.test.ts` already asserts `req.context.tenantId` flows through; tightened here by `tenant-isolation.test.ts::context is set for authed requests`. |
| 2 | `requireRole.test.ts::unauthenticated → 401` — still green. |
| 3 | `tenant-isolation.test.ts::prisma.invite.findMany inside tenant A context returns only A's rows` |
| 4 | `npm run lint` flags a fixture file containing `prisma.$queryRaw\`SELECT * FROM invites\`` in a non-escape-hatch file. |
| 5 | `tenant-isolation.test.ts::tenant A API cannot read tenant B's invites end-to-end (bearer A → `/auth/invite-info?token=tokenFromB`)`. |

## 6. Definition of Done
**BE:** 5/5 AC · `Invite` auto-scoped (explicit `tenantId` filters removed from `UsersService` / `AuthService`) · every existing test still green · cross-tenant integration test passes · ESLint fails on raw `$queryRaw` outside the escape hatch · `TENANT_SCOPED_MODELS` registry exported + documented · `requireTenant` composition available for all future routes.
**FE:** N/A (infra-only).
**Ship:** 45+ existing tests still pass · new `tenant-isolation.test.ts` green · `npm run lint` passes on the repo and fails on a dedicated `.eslint-fixture.ts` · PR linked to Jira `2.2+2.3`.

## 7. Notes / Decisions
- **AsyncLocalStorage vs. request-passing:** chose ALS so every repo call is automatically scoped without threading `ctx` through every function signature. Drawback: context propagation depends on async chain integrity — avoid raw `EventEmitter` listeners; use `als.run(ctx, fn)` when bridging.
- **`User` is NOT tenant-scoped** at the extension layer — login must find a user by email cross-tenant. Authenticated routes rely on `req.context.tenantId` from the JWT instead.
- **Escape hatch:** `shared/db-escape.ts` exposes the raw client for admin/cross-tenant ops (Story 5.x). It's the only file allowed to run raw SQL — enforced by ESLint.
- **Registry grows with each story:** add the new model's delegate name to `TENANT_SCOPED_MODELS` whenever a `tenant_id` column is added (lead, contact, deal, invoice, payment, activity, audit_log, …).
- **Custom ESLint rule (future):** today's `no-restricted-syntax` blocks all `$queryRaw`; Story 18's perf work will upgrade to a real AST rule that allows raw SQL only with an explicit `tenantId` parameter.
