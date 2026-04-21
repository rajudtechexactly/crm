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

**Jira ID:** `1.2 + 1.4` · **Epic:** Authentication · **Priority / Points:** `P0 | 5`
**Title:** Login / Logout (stateless access token)
**Description:** Stateless JWT auth. Login issues a long-lived (7d) access token returned in JSON. Client persists it in `localStorage` and sends `Authorization: Bearer …` on every request. Logout = client clears storage; no server-side session/refresh row.
**Acceptance Criteria:**
- Given valid credentials, When user logs in, Then a 7d access JWT + user object are returned.
- Given invalid credentials, When user logs in, Then a generic "invalid credentials" error is returned (no user enumeration).
- Given an unverified user, When they log in, Then `EMAIL_NOT_VERIFIED` (403) is returned.
- Given a logged-in user, When they sign out, Then the FE clears the token and redirects to `/login`.
- Given any protected request with a missing / expired access token, When called, Then 401 is returned and FE clears + redirects to `/login`.

---

## 2. Context Check
- **Deps:** Story 1.1+2.1 done (`users.is_verified` exists); API Foundation in place.
- **Migrations:** none (refresh_tokens dropped — see Story 1.5+ for any future session table).
- **Env:** `JWT_ACCESS_SECRET`, `ACCESS_TTL=7d`.
- **New endpoints:** `POST /auth/login` (200) only. No `/auth/refresh`, no `/auth/logout`.
- **FE routes:** `/login` (replace placeholder); post-login redirect → `/`. Logout is FE-only.

## 3. Files to Touch
| Layer | Path |
|---|---|
| DB | none (refresh_tokens table dropped) |
| API | `apps/api/modules/auth/{service,controller,routes,schema}.ts` · `shared/jwt.ts` · `shared/middleware/requireAuth.ts` |
| Tests | `apps/api/modules/auth/login.test.ts` |
| FE | `apps/web/src/features/auth/{pages/Login,api/useLogin,api/useLogout,schema}.tsx` · `shared/api/client.ts` (401 → clear + redirect) · `shared/auth/store.ts` (Zustand + `persist` to localStorage) |
| Types | `packages/shared-types/auth.ts` — `loginSchema`, `LoginResponse`, `CurrentUser` |
| Postman | EPIC 1 folder: `Login` (auto-saves `{{accessToken}}`) |

## 4. Implementation Steps
**BE:**
1. `shared/jwt.ts`: `signAccess({sub,tenantId,role})` HS256, TTL from `ACCESS_TTL` (default 7d) · `verifyAccess`.
2. `AuthService.login(email,pw)`: lookup → bcrypt compare. Missing OR mismatch → `AppError('INVALID_CREDENTIALS',401)` (same message — no enumeration). `!isVerified` → `AppError('EMAIL_NOT_VERIFIED',403)`. Sign access; return `{accessToken, user:{id,email,role,tenantId}}`.
3. Zod `loginSchema` (email, password min 1). Thin controller. Login rate-limit 10/min/IP (inline).
4. `requireAuth` middleware: pulls Bearer token, `verifyAccess`, attaches `req.context = {userId,tenantId,role}` for every later protected route.
5. Tests: happy login · wrong pw / unknown email both → `INVALID_CREDENTIALS` · unverified → `EMAIL_NOT_VERIFIED`.

**FE:**
1. Zustand `authStore` — `{accessToken, user, setSession, clear}` with `persist` middleware → `localStorage` key `crm.auth` (survives page reload, no bootstrap call needed).
2. `LoginPage`: RHF + Zod → on success `setSession` + redirect to `/`. Map `EMAIL_NOT_VERIFIED` → CTA to `/verify-email`.
3. axios interceptor: attach `Authorization: Bearer ${accessToken}`; on **401** → `clear()` + redirect `/login` (no retry — stateless tokens, nothing to refresh).
4. `useLogout` → just `clear()` + redirect `/login`. No backend call.
5. `RedirectIfAuthed` guards `/login` and `/signup` so authed users bounce to `/`.

## 5. Acceptance Verification
| AC | Proof |
|---|---|
| 1 | `login.test.ts::returns access token + user on valid credentials` |
| 2 | `login.test.ts::wrong pw and unknown email both return INVALID_CREDENTIALS (no enumeration)` |
| 3 | `login.test.ts::unverified user is blocked with EMAIL_NOT_VERIFIED` |
| 4 | manual smoke — Sign out button → `clear()` + redirect `/login`; localStorage `crm.auth` cleared |
| 5 | manual smoke — delete localStorage entry, hit `/leads` → 401 → interceptor clears + redirects `/login` |

## 6. Definition of Done
**BE:** 5/5 AC · constant-time bcrypt compare · no user enumeration · rate-limit login (10/min/IP) · `requireAuth` middleware ready for protected routes · lint/types/tests green · standard envelope.
**FE:** LoginPage with loading/empty/error · session survives reload via Zustand `persist` · 401 → clear + redirect to `/login` · logout = pure client clear · `RedirectIfAuthed` guards `/login` `/signup` · keyboard-complete · toasts on failures · mobile@360 · zero console warnings.
**Ship:** manual smoke (login → reload still on dashboard → sign out → can't reach `/` → log back in) · Postman `Login` request added under EPIC 1 (auto-saves `{{accessToken}}`) · PR linked to Jira `1.2+1.4`.

## 7. Notes / Decisions
- **Stateless access-token-only auth** (user choice). No refresh tokens, no httpOnly cookies, no `refresh_tokens` table — all dropped in migration `remove_refresh_tokens`.
- **Trade-off accepted:** access token persisted in `localStorage` is JS-readable (XSS risk). User explicitly chose simplicity over the cookie/refresh dance.
- **Token TTL:** 7 days. Tune `ACCESS_TTL` to taste. Server has no revoke list — early "logout everywhere" requires rotating `JWT_ACCESS_SECRET` or adding a denylist later.
- **Login-gate (from 1.1+2.1 AC 2):** `!isVerified` → `EMAIL_NOT_VERIFIED` (403); FE maps to resend-verification CTA.
- **`requireAuth` middleware** ships here for reuse by every later protected route.
