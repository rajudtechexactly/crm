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

**Jira ID:** `5.1 + 5.2 + 5.3` · **Epic:** Admin Panel (Basic) · **Priority / Points:** `P0 | 13`
**Title:** Admin Panel — Login + Tenant List/Detail + Suspend/Reactivate
**Description:** Platform super-admin realm separate from tenant users. Admins log in at `/admin`, see a paginated list of all tenants with plan + user count + last activity, open tenant detail (users, invoice count, lead count), and suspend/reactivate tenants. Ships as one panel — login alone has no user value, suspend needs the list to be useful.
**Acceptance Criteria:**
- Given a platform admin, When logging in at `/admin`, Then they access the admin dashboard.
- Given a tenant user, When hitting `/admin/*`, Then 403 is returned.
- Given 50 tenants, When admin lists, Then a paginated table renders.
- Given a tenant ID, When admin opens detail, Then user list, invoice count, lead count are shown.
- Given a suspended tenant, When any of its users logs in, Then 403 with "account suspended" is returned.
- Given a reactivated tenant, When users log in, Then login succeeds.

---

## 2. Context Check
- **Deps:** 1.2 + 1.4 (Auth + JWT issuance), 2.2 + 2.3 (Tenant model + tenant-scoped User), 1.5 (RBAC pattern reused for `requirePlatformAdmin`), 4.1+ (Invoice counts in detail), 3.x (Lead counts in detail).
- **Migrations:** `add_platform_admin` — `CREATE TABLE platform_admins (id uuid PK, email text UNIQUE, password_hash text, name text NULL, is_active bool DEFAULT true, created_at timestamptz, updated_at timestamptz)`. Tenant already has `suspended_at timestamptz NULL` from `init` migration — `tenant.suspendedAt !== null` means suspended (no schema change needed).
- **Env:** `PLATFORM_ADMIN_BOOTSTRAP_EMAIL` + `PLATFORM_ADMIN_BOOTSTRAP_PASSWORD` (only used on first boot when `platform_admins` is empty — seeds the very first super admin so the panel has someone to log in with).
- **JWT:** add `actor: 'tenant' | 'platform'` claim. Existing `signAccessToken(...)` keeps writing `actor:'tenant'`; new `signAdminAccess(adminId)` writes `actor:'platform'`. Verifier discriminates in middleware.
- **New infra:** `apps/api/src/modules/platform/{auth,tenants}/*` namespace (kept distinct from existing per-tenant `/admin/ping` placeholder under `tenant-scope`). New `requirePlatformAdmin` middleware (rejects 403 PLATFORM_ADMIN_REQUIRED for tenant tokens; 401 for missing/invalid). Suspended-tenant gate added to `auth/service.ts::login` — checks `tenant.suspendedAt` BEFORE password check, returns 403 `ACCOUNT_SUSPENDED`.
- **FE:** Separate axios instance under `features/admin/api/adminClient.ts` (own bearer key + own 401 redirect to `/admin/login`). New Zustand store keyed `crm.admin.auth` (separate from `crm.auth`) so a tenant + platform admin can be logged in side-by-side in different tabs without collision. New `AdminShell` (rose accent — distinct from tenant indigo) + `RequireAdminAuth` route guard.

## 3. Files to Touch
| Layer | Path |
|---|---|
| DB | `packages/db/prisma/schema.prisma` (+ `PlatformAdmin` model; verify `Tenant.suspendedAt`) · `packages/db/prisma/migrations/<ts>_add_platform_admin/migration.sql` (dev + `crm_test`) |
| Shared | `packages/shared-types/src/admin.ts` (new — `AdminLoginInput`, `PlatformAdminMe`, `TenantListItem`, `TenantDetail`, paginated envelope) · re-export from `index.ts` |
| API | `apps/api/src/shared/config.ts` (+ `platformAdminBootstrapEmail`, `platformAdminBootstrapPassword`) · `apps/api/src/shared/auth/jwt.ts` (+ `actor` claim, `signAdminAccess`) · `apps/api/src/shared/auth/{requireAuth,requirePlatformAdmin}.ts` (new middleware) · `apps/api/src/modules/auth/service.ts` (suspended-tenant gate in login) · `apps/api/src/modules/platform/{auth,tenants}/{controller,service,routes,schema}.ts` (new) · `apps/api/src/modules/platform/bootstrap.ts` (new — first-boot seed) · `apps/api/src/server.ts` (mount `/api/admin`, call bootstrap on listen) |
| Tests | `apps/api/src/modules/platform/{platform-auth,platform-tenants-list,platform-tenants-detail,platform-tenants-suspend,suspended-tenant-login}.test.ts` |
| FE | `apps/web/src/features/admin/api/adminClient.ts` · `apps/web/src/features/admin/store/adminAuth.ts` · `apps/web/src/features/admin/api/{useAdminLogin,useAdminMe,useTenants,useTenant,useSuspendTenant,useReactivateTenant}.ts` · `apps/web/src/features/admin/components/{AdminShell,RequireAdminAuth,SuspendTenantDialog,TenantStatusPill}.tsx` · `apps/web/src/features/admin/pages/{AdminLoginPage,TenantsListPage,TenantDetailPage}.tsx` · `apps/web/src/router.tsx` (+ `/admin/*`) |
| Postman | EPIC 5 folder: `Admin login`, `Admin me`, `List tenants`, `Get tenant`, `Suspend tenant`, `Reactivate tenant` |

## 4. Implementation Steps
**BE:**
1. **Migration** `add_platform_admin`: `CREATE TABLE platform_admins (id uuid PK DEFAULT gen_random_uuid(), email text NOT NULL UNIQUE, password_hash text NOT NULL, name text, is_active boolean NOT NULL DEFAULT true, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now())`. Apply to dev + `crm_test`. Add `PlatformAdmin` model to `schema.prisma`. Verify `Tenant.suspendedAt` already exists; if not, add `suspendedAt Boolean @default(false) @map("is_suspended")` and migrate.
2. **shared-types/admin.ts** — Zod: `AdminLoginInputSchema { email, password }`. DTOs: `PlatformAdminMe { id, email, name }`, `TenantListItem { id, name, plan, suspendedAt, userCount, createdAt, lastActivityAt }`, `TenantDetail { …TenantListItem, users: [{ id, email, name, role, isVerified }], invoiceCount, leadCount }`, `PaginatedTenants { items, page, pageSize, total }`.
3. **`shared/auth/jwt.ts`** — extend payload with `actor: 'tenant' | 'platform'`. `signAccessToken({ userId, tenantId, role })` → `actor:'tenant'`. New `signAdminAccess({ adminId })` → `actor:'platform'`. `verifyAccessToken` returns the discriminated union.
4. **`shared/auth/requireAuth.ts`** — for `actor:'platform'` tokens, do NOT load tenant context (no ALS for platform); just attach `req.platformAdmin = { id }`. Keep existing tenant flow untouched.
5. **`shared/auth/requirePlatformAdmin.ts`** (new) — 401 if no token, 403 `PLATFORM_ADMIN_REQUIRED` if token's `actor !== 'platform'`, then load admin row, 403 if `is_active=false`. Attach `req.platformAdmin = { id, email, name }`.
6. **`modules/platform/bootstrap.ts`** (new) — on API boot: if `platform_admins` is empty AND `PLATFORM_ADMIN_BOOTSTRAP_EMAIL`/`_PASSWORD` are set → bcrypt hash the password and insert. Idempotent (no-op on subsequent boots). Logs "platform admin bootstrapped" once.
7. **`modules/platform/auth/*`** — `POST /admin/auth/login` (email + password → bcrypt compare → `signAdminAccess` → `{ token, admin }`); `GET /admin/auth/me` (gated by `requirePlatformAdmin` → returns `PlatformAdminMe`).
8. **`modules/platform/tenants/*`** — all gated by `requirePlatformAdmin`:
   - `GET /admin/tenants?page=1&pageSize=20&q=` → list with `userCount` (subquery `COUNT(users WHERE tenant_id=...)`), `lastActivityAt` (`MAX(GREATEST(invoices.updated_at, leads.updated_at))` — `null` if no activity), `total`. Default `pageSize=20`, max `100`.
   - `GET /admin/tenants/:id` → tenant + users (id/email/name/role/isVerified) + `invoiceCount` + `leadCount`. 404 if not found.
   - `POST /admin/tenants/:id/suspend` → `update tenant set suspendedAt=true`. Returns updated tenant. 409 if already suspended.
   - `POST /admin/tenants/:id/reactivate` → `update tenant set suspendedAt=false`. Returns updated tenant. 409 if not suspended.
9. **`modules/auth/service.ts::login`** — after loading user/tenant: if `tenant.suspendedAt` → throw `AppError('ACCOUNT_SUSPENDED', 403, 'Your account has been suspended. Contact support.')`. Place BEFORE `isVerified` check.
10. **`server.ts`** — mount `/api/admin` router. Call `bootstrapPlatformAdmin()` after listen.
11. **Tests** (5 files):
   - `platform-auth.test.ts`: bootstrap admin → wrong password → 401; right password → 200 + token with `actor:'platform'`; `GET /admin/auth/me` with that token → admin payload; same with tenant token → 403 `PLATFORM_ADMIN_REQUIRED`.
   - `platform-tenants-list.test.ts`: seed 3 tenants → admin lists → all 3 returned with `userCount` + `total=3`; `pageSize=2&page=1` → 2 items; `q=acme` → filtered.
   - `platform-tenants-detail.test.ts`: seed tenant + 2 users + 3 invoices + 2 leads → detail returns `userCount=2, invoiceCount=3, leadCount=2`, users array has the right rows; cross-realm tenant token → 403.
   - `platform-tenants-suspend.test.ts`: suspend → tenant.suspendedAt=true; suspend again → 409 ALREADY_SUSPENDED; reactivate → false; reactivate again → 409 NOT_SUSPENDED.
   - `suspended-tenant-login.test.ts`: suspend tenant → tenant user POST `/auth/login` → 403 `ACCOUNT_SUSPENDED`; reactivate → login succeeds.

**FE:**
1. **`features/admin/api/adminClient.ts`** — separate axios instance with `Authorization` from `crm.admin.auth` localStorage key + 401 interceptor that redirects to `/admin/login`. Mirrors the tenant `client.ts` pattern but isolated.
2. **`features/admin/store/adminAuth.ts`** — Zustand store, keyed `crm.admin.auth`. `{ token, admin, login(token, admin), logout() }`. Persists to localStorage.
3. **`features/admin/api/*` hooks** — `useAdminLogin`, `useAdminMe`, `useTenants(page,pageSize,q)`, `useTenant(id)`, `useSuspendTenant`, `useReactivateTenant`.
4. **`features/admin/components/AdminShell.tsx`** — sidebar + topbar with rose accent (matches "shipping danger zone" feel — distinct from tenant indigo). Sidebar: Tenants. Topbar: admin email + logout.
5. **`features/admin/components/RequireAdminAuth.tsx`** — redirects to `/admin/login` if no token; otherwise calls `useAdminMe` once to validate.
6. **`features/admin/components/SuspendTenantDialog.tsx`** — typed-confirm "type suspend" dialog (rose primary). Shows tenant name + user count + last activity in body.
7. **`features/admin/components/TenantStatusPill.tsx`** — green "Active" or rose "Suspended".
8. **`features/admin/pages/AdminLoginPage.tsx`** — reuses tenant `AuthLayout` with rose accent override on the brand panel ("Platform Admin" headline). Email + password form, sonner toast on error.
9. **`features/admin/pages/TenantsListPage.tsx`** — server-paginated table: name | plan | users | last activity | status | row-click → detail. Search input top-right (debounced 300ms). Skeleton on first load; empty state "No tenants yet."
10. **`features/admin/pages/TenantDetailPage.tsx`** — eyebrow → tenant name + status pill; meta strip (created, last activity, plan); 3-up stat cards (users, invoices, leads); users table; Suspend / Reactivate button top-right (opens dialog).
11. **`router.tsx`** — `/admin/login` (public) + `/admin/*` wrapped in `RequireAdminAuth` + `AdminShell`: `/admin` → redirect to `/admin/tenants`, `/admin/tenants`, `/admin/tenants/:id`.

## 5. Acceptance Verification
| AC | Proof |
|---|---|
| 1 | `platform-auth.test.ts::login → 200 + token; me → admin payload`. Manual: `/admin/login` redirects to `/admin/tenants`. |
| 2 | `platform-auth.test.ts::tenant token on /admin/auth/me → 403 PLATFORM_ADMIN_REQUIRED`. |
| 3 | `platform-tenants-list.test.ts::pageSize=2 → 2 items, total=3`. Manual: 50-tenant seed in dev shows pagination. |
| 4 | `platform-tenants-detail.test.ts::detail returns userCount/invoiceCount/leadCount + users array`. |
| 5 | `suspended-tenant-login.test.ts::suspended tenant login → 403 ACCOUNT_SUSPENDED`. |
| 6 | `suspended-tenant-login.test.ts::reactivate → login succeeds`. |

## 6. Definition of Done
**BE:** `platform_admins` table + `PlatformAdmin` model migrated to dev + `crm_test` · JWT `actor` claim shipped + `requirePlatformAdmin` middleware · platform/auth + platform/tenants modules ship · suspended-tenant login gate in place · bootstrap seed runs on first boot · all 5 new test files + 6 ACs green · 173+ existing tests still green · ESLint clean.
**FE:** `/admin/login` + `/admin/tenants` + `/admin/tenants/:id` ship · separate auth store doesn't collide with tenant auth · suspend/reactivate dialogs work · web typecheck clean.
**Ship:** Postman EPIC 5 folder (6 requests) · API+web typecheck clean · PR linked to Jira `5.1 + 5.2 + 5.3`.

## 7. Notes / Decisions
- **Separate `PlatformAdmin` model over `User.isPlatformAdmin` flag** — admins don't belong to a tenant, don't have RBAC roles, and shouldn't be reachable via tenant-scoped queries. A flag would force every tenant query to filter `isPlatformAdmin=false`, leak admins into the User table, and complicate the User schema. Separate model = clean realm.
- **JWT `actor` claim discriminates the realm** — same secret + same `Authorization: Bearer` header across both panels, but middleware refuses to mix them. Future P3+ multi-replica swap stays trivial.
- **Suspension blocks login only, not in-flight requests** — explicit choice. If we forced 403 on every authenticated request, we'd need to invalidate live sessions which means a token revocation list (not in P1). Token expires in 1h → suspended user is locked out within an hour. Acceptable for P1; revisit when payment-default suspensions land in P3.
- **`lastActivityAt` is `MAX(invoices.updated_at, leads.updated_at)`** — cheap and good enough. P3 can switch to a denormalized `tenants.last_activity_at` updated by domain events.
- **No "create platform admin" UI in P1** — bootstrap env handles the very first one. Adding more admins is a manual SQL exercise until we ship `/admin/admins` (out of scope for 5.x).
