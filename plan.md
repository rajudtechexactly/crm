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

**Jira ID:** `1.3` · **Epic:** Authentication · **Priority / Points:** `P0 | 3`
**Title:** Forgot Password / Reset Flow
**Description:** Users request a password reset link and set a new password.
**Acceptance Criteria:**
- Given a registered email, When user submits "forgot password", Then a one-time reset token (1hr expiry) is emailed.
- Given a valid reset token, When user submits new password, Then password is hashed (bcrypt) and updated.
- Given an expired/invalid token, When user submits, Then request is rejected.

---

## 2. Context Check
- **Deps:** Stories 1.1+2.1 and 1.2+1.4 done; `EmailService` + `SMTP_*` in place.
- **Migrations:** `password_reset_tokens(id, user_id, token_hash UNIQUE, expires_at, used_at?, created_at)`.
- **Env:** `RESET_TOKEN_TTL_HOURS=1` (new, defaults to 1).
- **New endpoints:** `POST /auth/forgot-password` (always 204 — anti-enumeration), `POST /auth/reset-password` (200 / 410).
- **FE routes:** `/forgot-password` and `/reset-password?token=` (replace placeholders).

## 3. Files to Touch
| Layer | Path |
|---|---|
| DB | `packages/db/prisma/schema.prisma` — add `PasswordResetToken` · `prisma migrate dev --name password_reset_tokens` |
| API | `apps/api/modules/auth/{service,controller,routes,schema}.ts` · `shared/email/templates.ts` (add `reset-password`) |
| Tests | `apps/api/modules/auth/{forgot-password,reset-password}.test.ts` |
| FE | `apps/web/src/features/auth/{pages/ForgotPassword,pages/ResetPassword,api/useForgotPassword,api/useResetPassword,schema}.tsx` |
| Types | `packages/shared-types/auth.ts` — `forgotPasswordSchema`, `resetPasswordSchema` |
| Postman | EPIC 1 folder: `Forgot Password`, `Reset Password` |

## 4. Implementation Steps
**BE:**
1. Prisma: `PasswordResetToken { id, userId, tokenHash @unique, expiresAt, usedAt?, createdAt }` + `migrate dev`.
2. `AuthService.requestPasswordReset(email)`: find user; if exists → random 32B hex, store SHA-256 hash row (TTL 1h), send `reset-password` template with raw link `${APP_URL}/reset-password?token=…`. **No-op silently if email unknown** (no enumeration). Always 204.
3. `AuthService.resetPassword(token, newPassword)`: SHA-256 lookup → 410 `TOKEN_INVALID` / `TOKEN_EXPIRED` if missing/`usedAt`/expired. tx: bcrypt(12) → `users.passwordHash`; mark `usedAt`; **revoke all other unused reset tokens for that user** (defense-in-depth).
4. Add `reset-password` email template with brand-styled HTML + clear link.
5. Zod `forgotPasswordSchema` (email). `resetPasswordSchema` (token, password — same rules as signup).
6. Thin controllers, login rate-limit applies to both endpoints.
7. Tests: known email → 204 + token row + email sent · unknown email → 204 + no row + no email (anti-enum) · valid token sets new bcrypt hash + revokes siblings · expired/used/unknown → 410.

**FE:**
1. `ForgotPasswordPage` (uses `AuthLayout`): RHF + Zod → on success toast "If that email exists, we've sent a reset link" + show "check inbox" state (success regardless of server outcome — anti-enumeration on the client too).
2. `ResetPasswordPage` (uses `AuthLayout`): read `?token=`, RHF (password + confirmPassword) + Zod (passwords must match), `FieldInput` with show/hide + strength meter (reuse signup component) → on success toast + redirect `/login`. Map `TOKEN_EXPIRED`/`TOKEN_INVALID` to inline error + CTA back to `/forgot-password`.
3. Wrap both routes in `RedirectIfAuthed`; `LoginPage` "Forgot password?" link already targets `/forgot-password`.

## 5. Acceptance Verification
| AC | Proof |
|---|---|
| 1 | `forgot-password.test.ts::issues token + sends email for known email; silent 204 for unknown` |
| 2 | `reset-password.test.ts::valid token sets new bcrypt hash, marks token used, revokes siblings` |
| 3 | `reset-password.test.ts::expired/used/invalid token returns 410` |

## 6. Definition of Done
**BE:** 3/3 AC · always-204 from `/forgot-password` (anti-enumeration) · SHA-256 hash at rest, raw token only in email · bcrypt(12) for new password · sibling reset tokens revoked on use · login rate-limit applies · lint/types/tests green · standard envelope.
**FE:** ForgotPassword + ResetPassword pages with `AuthLayout` polish · shared Zod (matches signup rules) · password-match validation · password strength meter on reset · toasts on success/error · mobile@360 · zero console warnings · both routes guarded by `RedirectIfAuthed`.
**Ship:** manual smoke (forgot → inbox → click link → set new pw → login with new pw works → old pw rejected) · Postman `Forgot Password` + `Reset Password` added under EPIC 1 · PR linked to Jira `1.3`.

## 7. Notes / Decisions
- **Anti-enumeration:** `/forgot-password` always returns 204. Never reveal whether an email is registered (server *or* UI copy).
- **TTL:** 1 hour (per AC) — shorter than verify (24h) since password reset is higher-impact.
- **Sibling-token revoke** on consumption — if user requests reset twice, only the latest works; older tokens are killed.
- **No session invalidation on reset** (we're stateless JWT, no revoke list). Future hardening: rotate `JWT_ACCESS_SECRET` for global "log out all sessions", or add a per-user `password_changed_at` claim check in `requireAuth`.
- Token-hash + TTL pattern mirrors `email_verification_tokens` from Story 1.1+2.1 — both follow the same "hash at rest, raw in email, single-use" recipe.
