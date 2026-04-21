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

**Jira ID:** `1.5` · **Epic:** Authentication · **Priority / Points:** `P0 | 5`
**Title:** RBAC: Role & Permission Model
**Description:** Roles `OWNER`, `ADMIN`, `MEMBER` per tenant. Middleware enforces role on routes. Signup creator → `OWNER`.
**Acceptance Criteria:**
- Given a user with `MEMBER` role, When they call an `ADMIN`-only endpoint, Then 403 is returned.
- Given an `OWNER`, When they invite a user, Then role can be assigned at invite time.
- Given seed data, When a tenant is created, Then the creator is auto-assigned `OWNER`.

---

## 2. Context Check
- **Deps:** 1.1+2.1 done (`Role` enum + `createWithOwner` already assigns `OWNER`), 1.2+1.4 done (`requireAuth` + JWT carries `role`).
- **Migrations:** none — `users.role` enum (`OWNER/ADMIN/MEMBER`) already exists.
- **Env:** none new.
- **New endpoints:** `GET /auth/me` (requireAuth) for the current user · example ADMIN-only route wired to prove the 403 path (e.g., `GET /admin/ping`).
- **FE:** `useRole()` hook + `<RoleGate minRole="ADMIN">` component · axios 403 → toast "You don't have permission for that" · topbar already shows `user.role`.

## 3. Files to Touch
| Layer | Path |
|---|---|
| DB | none |
| API | `shared/rbac.ts` (role rank helper) · `shared/middleware/requireRole.ts` · `modules/auth/{controller,routes}.ts` (add `/auth/me`) · `modules/admin/routes.ts` (demo admin-only ping) |
| Tests | `apps/api/shared/middleware/requireRole.test.ts` · assertion in `signup.test.ts` that creator role is `OWNER` |
| FE | `apps/web/src/shared/auth/useRole.ts` · `apps/web/src/shared/ui/RoleGate.tsx` · `shared/api/client.ts` (403 → toast) · sidebar/nav uses `RoleGate` to hide ADMIN-only links for MEMBER |
| Types | `packages/shared-types/auth.ts` — `hasRole(actual, min)` helper; `Role` already exported |
| Postman | EPIC 1 folder: `Me (protected)` · `Admin ping (403 demo)` |

## 4. Implementation Steps
**BE:**
1. `shared/rbac.ts`: rank map `{MEMBER:1, ADMIN:2, OWNER:3}` · `isAtLeast(actual, min): boolean` · `hasRole` exported via shared-types.
2. `shared/middleware/requireRole.ts`: factory `requireRole(min: Role)` → reads `req.context.role` (set by `requireAuth`), throws `Errors.forbidden('FORBIDDEN','Requires role X or higher')` if rank insufficient. Composes: `[requireAuth, requireRole('ADMIN')]`.
3. `GET /auth/me` (requireAuth) → returns the `CurrentUser` payload from the store; used by FE as a session-sanity ping.
4. Stand up a tiny `modules/admin/routes.ts` with `GET /admin/ping` guarded by `[requireAuth, requireRole('ADMIN')]` — exists to prove AC 1 with an integration test and to slot later admin endpoints (Story 5.1 etc.) into the same module.
5. Tests: MEMBER hitting admin-only → 403 with `FORBIDDEN` · OWNER hitting same → 200 · unauthenticated → 401 · signup.test.ts already asserts creator's role is `OWNER` (AC 3 — verify / extend).

**FE:**
1. `useRole(min: Role): boolean` — reads `user.role` from auth store, returns `isAtLeast` check.
2. `<RoleGate minRole="ADMIN">` — renders children only if `useRole(min)` passes; optional `fallback` prop.
3. Sidebar / topbar: wrap ADMIN-only nav items (e.g., "Invite teammate", "Tenant settings") in `RoleGate` so MEMBER users never see them.
4. axios 403 handling: global interceptor branch → `toast.error("You don't have permission for that.")` (in addition to throwing the typed `ApiClientError`, so pages can still handle locally if needed).
5. Topbar already displays `user.role` — keep. Optionally add a small role-tinted badge (OWNER=indigo, ADMIN=amber, MEMBER=slate).

## 5. Acceptance Verification
| AC | Proof |
|---|---|
| 1 | `requireRole.test.ts::MEMBER on admin-only route returns 403 FORBIDDEN` + `::OWNER passes` |
| 2 | RBAC model supports role-on-invite (Zod + `Role` type exported, `requireRole('OWNER')` guards the invite route) — end-to-end proof ships with Story 1.6 |
| 3 | `signup.test.ts::creates tenant + user with role=OWNER` (assertion already exists; tightened to check rank, not just string) |

## 6. Definition of Done
**BE:** 3/3 AC · central rank helper (no string-compare `role === 'ADMIN'` anywhere outside `rbac.ts`) · `requireRole` composes with `requireAuth` · 403 returns `FORBIDDEN` envelope · lint/types/tests green.
**FE:** `useRole` + `RoleGate` wrap every ADMIN-only nav item · global 403 toast · topbar role badge · mobile@360 · zero console warnings.
**Ship:** manual smoke (login as OWNER → `/admin/ping` 200 → temporarily flip user's `role` to `MEMBER` in DB, refresh token, re-hit → 403 + toast) · Postman `Me` + `Admin ping` under EPIC 1 · PR linked to Jira `1.5`.

## 7. Notes / Decisions
- **Role rank:** OWNER(3) > ADMIN(2) > MEMBER(1). All gating uses `isAtLeast`; no scattered string equality.
- **Route composition:** `router.get('/thing', requireAuth, requireRole('ADMIN'), handler)` is the canonical pattern — copy it on every protected route from Story 2.4 onward.
- **AC 2 is enabled here, proved in Story 1.6:** the invite flow will validate `{ email, role }` and guard with `requireRole('ADMIN')`; this story delivers the primitives.
- **Creator → OWNER** was already implemented in Story 1.1+2.1 (`createWithOwner`); this story adds the *enforcement* layer for everything else.
- **Future (Story 17):** custom per-tenant roles + field-level perms will extend this with a permission matrix. For now, three fixed roles are sufficient.
- JWT carries `role` at issue time; rotating a user's role requires them to re-login (stateless trade-off). Acceptable for MVP.
