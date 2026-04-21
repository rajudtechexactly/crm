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

**Jira ID:** `1.6` · **Epic:** Authentication · **Priority / Points:** `P1 | 5`
**Title:** Invite Team Member
**Description:** OWNER/ADMIN invites users by email; invitee accepts to join the tenant with the assigned role.
**Acceptance Criteria:**
- Given an OWNER, When they submit email + role, Then an invite token is emailed.
- Given a valid invite token, When invitee signs up, Then they join the existing tenant (no new tenant created).
- Given an expired invite (>7d), When used, Then it is rejected.

---

## 2. Context Check
- **Deps:** 1.1+2.1, 1.2+1.4, 1.5 done — RBAC primitives (`requireRole`), `EmailService`, `AuthLayout` all available.
- **Migrations:** `invites(id, tenant_id, email, role, token_hash UNIQUE, invited_by_user_id, expires_at, used_at?, created_at)`.
- **Env:** `INVITE_TTL_DAYS=7` (new, defaults to 7).
- **New endpoints:** `POST /users/invite` (requireAuth + ADMIN) · `GET /auth/invite-info?token=` (public preview) · `POST /auth/accept-invite` (public → creates user + auto-login).
- **FE routes:** `/accept-invite?token=` (public, `RedirectIfAuthed`) · "Invite teammate" dashboard card → modal, gated with `RoleGate minRole="ADMIN"`.

## 3. Files to Touch
| Layer | Path |
|---|---|
| DB | `packages/db/prisma/schema.prisma` — add `Invite` · `prisma migrate dev --name invites` |
| API | `apps/api/modules/users/{service,controller,routes,schema}.ts` · `modules/auth/{service,controller,routes}.ts` (add `accept-invite` + `invite-info`) · `shared/email/templates.ts` (add `invite`) |
| Tests | `apps/api/modules/users/invite.test.ts` · `apps/api/modules/auth/accept-invite.test.ts` |
| FE | `apps/web/src/features/team/{components/InviteMemberDialog,api/useInvite,schema}.tsx` · `apps/web/src/features/auth/{pages/AcceptInvite,api/useAcceptInvite,api/useInviteInfo,schema}.tsx` |
| Types | `packages/shared-types/auth.ts` — `inviteSchema`, `acceptInviteSchema`, `InviteInfo` |
| Postman | EPIC 1 folder: `Invite`, `Invite info`, `Accept Invite` |

## 4. Implementation Steps
**BE:**
1. Prisma: `Invite { id, tenantId, email, role Role, tokenHash @unique, invitedByUserId, expiresAt, usedAt?, createdAt }` + `migrate dev`.
2. `UsersService.invite(ctx, {email, role})`: validate — ADMIN cannot invite OWNER (only OWNER can) → 403 `CANNOT_INVITE_OWNER`; email already in tenant → 409 `ALREADY_MEMBER`; generate 32B hex, store SHA-256 hash (TTL from `INVITE_TTL_DAYS`), email `invite` template with raw link `${APP_URL}/accept-invite?token=…`.
3. `AuthService.getInviteInfo(token)`: SHA-256 lookup → 410 if missing/used/expired; return `{email, role, tenantName, invitedBy}` for FE preview.
4. `AuthService.acceptInvite(token, password)`: SHA-256 lookup → 410 if missing/used/expired; tx: create user `{ tenantId, email, passwordHash: bcrypt(password,12), role, isVerified: true }`, mark invite `usedAt`, revoke sibling open invites for same email+tenant; sign access JWT; return `{accessToken, user}`.
5. Zod: `inviteSchema {email, role ∈ [OWNER, ADMIN, MEMBER]}` · `acceptInviteSchema {token, password}` (same password rule as signup).
6. Routes: `POST /users/invite` → `[requireAuth, requireRole('ADMIN'), validate, handler]` · `GET /auth/invite-info` (public) · `POST /auth/accept-invite` (public, auth-limited).
7. New `invite` email template — brand button, inviter name, tenant name, role badge, "Accept invitation" CTA.
8. Tests: OWNER invites ADMIN/MEMBER · ADMIN invites MEMBER · ADMIN invites OWNER → 403 · MEMBER invites → 403 · duplicate email in tenant → 409 · accept valid → user created, `isVerified=true`, `tenant_id` matches · accept expired/used → 410.

**FE:**
1. `InviteMemberDialog` (shadcn-style Radix Dialog) triggered from dashboard card "Invite teammate" (wrapped in `RoleGate minRole='ADMIN'`). Form: email + role select (OWNER option disabled unless current user is OWNER). On submit → toast + close.
2. `AcceptInvitePage` (uses `AuthLayout`): on mount fetch `/auth/invite-info?token=`; show tenant name + role badge + email; render password + confirm form with `PasswordStrength`; submit → auto-login via `setSession(remember=true)` → redirect `/`.
3. `useInvite`, `useInviteInfo`, `useAcceptInvite` hooks. Map `CANNOT_INVITE_OWNER` / `ALREADY_MEMBER` / `TOKEN_*` codes to friendly toasts.
4. Wrap `/accept-invite` in `RedirectIfAuthed` — if already signed in, show CTA to sign out first rather than silently joining the wrong tenant.

## 5. Acceptance Verification
| AC | Proof |
|---|---|
| 1 | `invite.test.ts::OWNER can invite with email + role — token row stored + invite email sent` |
| 2 | `accept-invite.test.ts::valid token creates user in existing tenant with invited role, no new tenant created` |
| 3 | `accept-invite.test.ts::expired token returns 410 TOKEN_EXPIRED` |

## 6. Definition of Done
**BE:** 3/3 AC · `requireRole('ADMIN')` guards `POST /users/invite` · OWNER-privilege check in service (ADMIN cannot invite OWNER) · duplicate-in-tenant guard (409 `ALREADY_MEMBER`) · SHA-256 hash at rest, raw token only in email · 7d TTL · invitee is `isVerified=true` (email proven via link click) · sibling-invite revoke on accept · lint/types/tests green.
**FE:** `InviteMemberDialog` behind `RoleGate(ADMIN)` (role select disables OWNER unless current user is OWNER) · `AcceptInvitePage` with tenant/role preview + password strength meter · typed error-code mapping to toasts · auto-login on accept + redirect `/` · `/accept-invite` guarded by `RedirectIfAuthed` with "sign out first" CTA when already authed · mobile@360.
**Ship:** manual smoke (OWNER invites a new email → inbox → click link → preview tenant+role → set password → lands on `/` in the same tenant with correct role) · Postman `Invite` + `Invite info` + `Accept Invite` added · PR linked to Jira `1.6`.

## 7. Notes / Decisions
- **Privilege rule:** OWNER can invite any role · ADMIN can invite ADMIN or MEMBER only. Enforced in `UsersService.invite` (defense in depth — `requireRole('ADMIN')` is the outer gate).
- **Email normalized** to lowercase at Zod parse; duplicate check compares normalized forms.
- **Invitee is verified on accept** — clicking the email link proves ownership, so no separate verify flow.
- **Sibling-invite revoke on accept** — mirrors the password-reset pattern: older open invites for the same email+tenant are marked used to avoid stale links.
- **Signup vs. accept-invite:** `POST /auth/signup` creates a *new tenant* (creator=OWNER); `POST /auth/accept-invite` creates a *user in an existing tenant* with the invite's role. Different endpoints, different invariants.
- **Future:** list pending invites, resend, revoke — ship with team-management UI (2.4 / follow-up).
