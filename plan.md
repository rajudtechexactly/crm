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

**Jira ID:** `15.1` · **Epic:** Team Management · **Priority / Points:** `P0 | 5`
**Title:** Team members — list, edit (name + role), soft-delete + restore
**Description:** Today the dashboard exposes "Invite teammate" via a dialog, but there's no surface to *see* who's already in the workspace, change a teammate's name or role, or remove someone who's left the company. Add a Team page (admin-only) with a member table, an edit drawer/dialog, and a soft-delete + restore flow.
**Acceptance Criteria:**
- AC1 — Given an authenticated ADMIN+ user, When they open `/settings/team`, Then they see every active member of their tenant with email, name, role, joined-on date, and an actions menu.
- AC2 — Given the actions menu on any member, When ADMIN clicks **Edit**, Then a dialog allows changing `name` + `role` with the OWNER-promotion / last-OWNER guards described in §2.4.
- AC3 — Given the actions menu, When ADMIN clicks **Remove from workspace**, Then a typed-confirm dialog asks for the email; on confirm the user is soft-deleted (logged-out, can't sign in, no longer appears in lists) but their authored history (deals, invoices, audit log) stays attributed to them.
- AC4 — Given a soft-deleted member, When ADMIN flips the table filter to **Removed**, Then the deleted row is visible with a **Restore** action that brings them back as a regular MEMBER (preserving id + history).
- AC5 — Given an attempt to soft-delete the last OWNER OR demote the last OWNER, Then the API returns 422 `LAST_OWNER_PROTECTED` and the FE shows an inline error.

---

## 2. Context Check

### 2.1 What exists going in.
- **`User` model** has `id`, `tenantId`, `email`, `name`, `phoneNumber`, `role` (`OWNER|ADMIN|MEMBER`), `isVerified`, `createdAt`, `updatedAt`. **No `deletedAt` or `deletedByUserId`** — User is not currently a soft-deletable model.
- **`GET /users` exists** (lists tenant members). ADMIN+ sees everyone; MEMBER sees only themselves. Returns `{ id, email, name, role }`. No `createdAt`, no `phoneNumber`, no soft-delete awareness.
- **`POST /users/invite` exists** (Story 5.x). ADMIN+ only; OWNER promotion gated to OWNERS.
- **`PATCH /users/me` exists** (self-profile name update). No admin-edit-other-user endpoint.
- **No DELETE endpoint** for users.
- **Invite flow** writes to `Invite` (separate model with `tokenHash` + `expiresAt`). On accept, the invite creates a User row. Soft-deleted users that get re-invited under the same email today would conflict (the `(tenantId, email)` unique would collide); see §2.7.
- **FE `/settings/team` route doesn't exist.** The Sidebar's "Settings" link points to `/settings/tenant` (org GSTIN/logo). The team-invite dialog is mounted directly on the Dashboard — no list view anywhere.
- **`useMembers` hook + `useInvite` hook** already in `apps/web/src/features/team/api/`. They use `GET /users` and `POST /users/invite`.
- **Soft-delete pattern** already exists for `Lead`, `Contact`, `Deal` (Story 10.2): `deletedAt` + `deletedByUserId` columns; the Prisma extension auto-filters `WHERE deletedAt IS NULL` for `findMany`/`findUnique` etc., and a separate `runIncludeDeleted` wrapper turns the filter off for trash views. We extend the same pattern to `User`.

### 2.2 The "soft-delete a User" decision matrix.
- **Why soft-delete, not hard-delete:** the user's `id` is referenced by `Deal.ownerUserId` (Restrict), `Lead.assigneeUserId` (SetNull), `Invoice.createdByUserId` (Restrict), `Payment.recordedByUserId`, `AuditLog.actorUserId`, `Message.senderId`, etc. Hard-deleting an owner of any deal would either fail (Restrict) or cascade-corrupt the audit trail (SetNull turns "Alice did X" into "deleted did X" silently). Soft-delete keeps every reference valid; the row is just marked dead.
- **Authorization scope:** ADMIN+ can edit / soft-delete any MEMBER or ADMIN. **Only an OWNER can edit / soft-delete another OWNER.** MEMBER can edit their own profile name only (existing `/users/me` endpoint).
- **Self-targets:** an ADMIN can NOT soft-delete themselves (footgun → instant lockout). They CAN edit their own name. They can NOT change their own role (would let an ADMIN promote themselves to OWNER). Use the existing `/users/me` for self-name edits; admin-edit other endpoint refuses self-targets.
- **The "last OWNER" trap:** if there's exactly one OWNER and you delete them OR demote them to ADMIN/MEMBER, the tenant is locked out of OWNER-only operations forever. Server-side guard: count OWNERs (excluding the target) — must be ≥ 1 after the operation. Returns 422 `LAST_OWNER_PROTECTED` otherwise.

### 2.3 Auth + session implications of soft-delete.
- A soft-deleted user might still hold a valid JWT until it expires (~15 min). We don't want them to keep using the app after removal.
- **`requireAuth` middleware reload check:** the existing middleware reads the JWT and trusts the `sub`/`tenantId`/`role` claims. We add a single `User.findUnique({ where: { id }, select: { deletedAt: true, role: true } })` and reject the request with 401 `USER_DEACTIVATED` if `deletedAt !== null`. This adds 1 indexed-lookup per request — measurable but acceptable; **mitigate** by caching the result in-memory for 60s keyed by `userId` (LRU, ~1k entries).
- **Token refresh:** the refresh-token endpoint already validates the user exists; extending to also check `deletedAt IS NULL` is a 1-line change.
- **Socket.IO gateway:** the auth middleware in `shared/chat/gateway.ts` validates the JWT but doesn't check the DB. Add the same `deletedAt` check on connect — soft-deleted users get disconnected.

### 2.4 Edit semantics — what's editable, by whom, with what guards.
- **`name`** — free-form string (max 120 chars, trimmed). ADMIN+ can edit any non-OWNER's name; OWNER can edit anyone's name; MEMBER can only edit their own (via existing `/users/me`).
- **`role`** — `OWNER | ADMIN | MEMBER`. Guards:
  - **Promote to OWNER:** only an OWNER can do this.
  - **Demote OWNER to ADMIN/MEMBER:** only an OWNER can do this; AND last-OWNER guard.
  - **Promote MEMBER → ADMIN, demote ADMIN → MEMBER:** any ADMIN+ can do this.
  - **Self-role-edit:** refused (use a different OWNER to demote yourself if needed).
- **`email`** — NOT editable in this story. Email-changes need re-verification flow + invalidating sessions etc. Future story.
- **`phoneNumber`** — editable on `/users/me` is future polish. Not in this story.

### 2.5 The endpoints.
- **`PATCH /users/:id`** (ADMIN+) — body `{ name?: string; role?: Role }`. Service enforces every guard from §2.4. Returns the updated `MemberDTO`.
- **`DELETE /users/:id`** (ADMIN+) — soft-deletes (sets `deletedAt = now`, `deletedByUserId = me`). Self-target → 422 `CANNOT_DELETE_SELF`. Last-OWNER → 422 `LAST_OWNER_PROTECTED`. Returns 204.
- **`POST /users/:id/restore`** (ADMIN+) — sets `deletedAt = null`, `deletedByUserId = null`. The restored user comes back with their old role (unless it was OWNER and an OWNER promotion happened in between — preserve it). Returns the updated DTO.
- **`GET /users?includeDeleted=1`** — extends the existing list endpoint with a query flag (ADMIN+ only). Without the flag, list excludes soft-deleted. With it, list includes them and adds `deletedAt` / `deletedByUserId` on each row.
- **`GET /users` adds extra columns** to the response: `createdAt` (joined-on date), `isVerified` (so the table can show "Pending invite" badge), `phoneNumber`. `MemberDTO` extended.

### 2.6 The list endpoint enrichment.
- Existing `MemberDTO` is `{ id, email, name, role }`. Extend to:
  ```ts
  type MemberDTO = {
    id: string;
    email: string;
    name: string | null;
    role: Role;
    phoneNumber: string | null;
    isVerified: boolean;
    createdAt: string;        // ISO8601
    deletedAt: string | null; // null when active
    deletedByUserId: string | null;
  };
  ```
- **Backwards-compat:** the leads-assignee picker already calls `useMembers()` and only reads `{ id, name, email, role }`. Adding extra fields is non-breaking.

### 2.7 Re-inviting a soft-deleted email.
- Today's `existingMember` check in `users/service.ts::invite` does `findFirst({ where: { tenantId, email } })` — the Prisma extension's auto-filter will need to include `deletedAt: null` once User joins the soft-delete set. So the invite check naturally skips soft-deleted users → re-invite works.
- BUT: the `(tenantId, email)` unique index would still collide on the *DB level* if a soft-deleted row exists. **Two options:**
  1. **Drop the unique, replace with a partial unique** `WHERE deleted_at IS NULL`. Re-inviting creates a new User row with the same email; the soft-deleted one stays in audit history.
  2. **On invite-accept, if a soft-deleted row exists with this `(tenantId, email)`, restore it** (clear `deletedAt`, set role to the new invite's role). This preserves the original `id` so all their old history (deals, audit) re-attaches naturally.
- **Going with #2.** It's the right product shape — "Alice came back" should re-light the same Alice. Implementation: invite-accept checks for a soft-deleted match before creating; if found, updates instead.

### 2.8 Last-OWNER guard — the SQL.
- For both delete and role-change-from-OWNER, the guard runs inside the same Prisma transaction:
  ```ts
  if (target.role === 'OWNER') {
    const remainingOwners = await tx.user.count({
      where: { tenantId: ctx.tenantId, role: 'OWNER', id: { not: target.id }, deletedAt: null },
    });
    if (remainingOwners === 0) {
      throw new AppError('LAST_OWNER_PROTECTED', 422,
        "Can't remove or demote the last OWNER. Promote someone else to OWNER first.");
    }
  }
  ```

### 2.9 Out of scope.
- **Email change.** Re-verification flow + session invalidation = its own story.
- **Hard-delete (purge).** Future "GDPR erasure" story; complex because of FK references to audit + invoices.
- **Bulk operations** (delete N users at once). MVP is one-at-a-time.
- **Permission groups / custom roles.** RBAC stays at OWNER/ADMIN/MEMBER.
- **Activity timeline per user** ("Alice did X yesterday"). Future "user detail" page.
- **Pending-invite management** (cancel sent invite, resend). The Invite table exists but its lifecycle UX is its own story.
- **Phone-number editing on profile.** Future polish.
- **2FA / SSO / SAML** — way out.
- **Audit-log entries for user edits.** The existing audit module covers invoices + payments; extending it to USER actions is a logical next step but adds surface beyond the AC.
- **Email notification when a member is deleted.** "You've been removed from Acme" courtesy email — future polish.

## 3. Files to Touch
| Layer | Path |
|---|---|
| DB | `packages/db/prisma/schema.prisma` (+ `User.deletedAt`, `User.deletedByUserId`; relax `(tenantId, email)` to a partial unique `WHERE deleted_at IS NULL`) · `packages/db/prisma/migrations/<ts>_user_soft_delete/migration.sql` |
| Shared types | `packages/shared-types/src/auth.ts` (extend `MemberDTO` with `phoneNumber`/`isVerified`/`createdAt`/`deletedAt`/`deletedByUserId`) · `packages/shared-types/src/user.ts` (NEW — `UpdateMemberInput`, `MemberListQuery`) · `packages/shared-types/src/index.ts` (re-export) |
| API (modify) | `apps/api/src/shared/db.ts` (add `User` to `SOFT_DELETABLE_MODELS`; add `User` to `TENANT_SCOPED_MODELS` if not already — verify) · `apps/api/src/shared/middleware/requireAuth.ts` (DB lookup gate `deletedAt IS NULL`; 60s LRU cache) · `apps/api/src/shared/chat/gateway.ts` (same gate on socket connect) · `apps/api/src/modules/users/service.ts` (extend `listMembers` with `includeDeleted`, add `updateMember`, `softDelete`, `restore`; extend invite-accept to revive soft-deleted rows) · `apps/api/src/modules/users/controller.ts` (handlers for the three new endpoints + `includeDeleted` query) · `apps/api/src/modules/users/routes.ts` (3 new routes + extend GET) · `apps/api/src/modules/users/schema.ts` (Zod for `UpdateMemberInput`) · `apps/api/src/modules/auth/refresh.ts` (gate on `deletedAt`) |
| API tests | `apps/api/src/modules/users/admin-edit.test.ts` (~6 cases — see §4) · `apps/api/src/modules/users/admin-soft-delete.test.ts` (~6 cases) · existing `list-members.test.ts` (UPDATE: assert new fields on the DTO; assert soft-deleted excluded) · existing `invite.test.ts` (UPDATE: re-invite soft-deleted email → revives the same row) |
| FE (new) | `apps/web/src/features/team/pages/TeamPage.tsx` (table view + filter tabs + actions menu) · `apps/web/src/features/team/components/EditMemberDialog.tsx` (name + role form with guard hints) · `apps/web/src/features/team/components/RemoveMemberDialog.tsx` (typed-confirm) · `apps/web/src/features/team/api/useUpdateMember.ts` · `apps/web/src/features/team/api/useSoftDeleteMember.ts` · `apps/web/src/features/team/api/useRestoreMember.ts` |
| FE (modify) | `apps/web/src/features/team/api/useMembers.ts` (accept `{ includeDeleted }`) · `apps/web/src/features/team/schema.ts` (add `updateMemberSchema`) · `apps/web/src/app/router.tsx` (add `/settings/team`) · `apps/web/src/app/Sidebar.tsx` (add "Team" link under Setup, ADMIN+ only) · `apps/web/src/features/dashboard/pages/DashboardPage.tsx` (the "Invite teammate" button keeps working — point it at `/settings/team` as well, OR keep the dialog and add a "Manage team" link) |
| FE tests | none new (component-test ceremony for jsdom is heavyweight; manual + e2e covers it) |
| Postman | "Users" folder updated — `GET Members` (with `includeDeleted=1` example), new `PATCH Update member`, new `DELETE Remove member`, new `POST Restore member` |
| Docs | `user_manual.html` — new "Team management" section under Account & team |

## 4. Implementation Steps

### 4.1 DB
1. **Schema** — add to `User`:
   ```prisma
   deletedAt       DateTime? @map("deleted_at") @db.Timestamptz(6)
   deletedByUserId String?   @map("deleted_by_user_id") @db.Uuid
   deletedBy       User?     @relation("usersDeletedBy", fields: [deletedByUserId], references: [id], onDelete: SetNull)
   usersDeleted    User[]    @relation("usersDeletedBy")
   ```
2. **Replace `@@unique([tenantId, email])`** with a partial unique index built in the migration:
   ```sql
   ALTER TABLE "users" DROP CONSTRAINT "users_tenantId_email_key";
   CREATE UNIQUE INDEX "users_tenant_email_active_uq"
     ON "users" ("tenant_id", "email") WHERE "deleted_at" IS NULL;
   ```
3. Add `@@index([tenantId, deletedAt])` for the list query.
4. Migration `<ts>_user_soft_delete` — add columns + drop-and-recreate the unique index.
5. Apply to dev + test DBs; `prisma generate`.

### 4.2 BE — Prisma extension wires
1. **`shared/db.ts`** — add `"User"` to `SOFT_DELETABLE_MODELS`. The existing extension already injects `deletedAt: null` on `WHERE_OPS` for soft-deletable models; this gives us free filtering on every user query.
2. **`runIncludeDeleted`** wrapper — already exists; the `GET /users?includeDeleted=1` handler wraps its call with it.

### 4.3 BE — auth gate on `deletedAt`
1. **`shared/middleware/requireAuth.ts`** — after JWT verify, look up the user (60s LRU cache keyed by userId, value `{ deletedAt }`). If `deletedAt !== null`, throw `AppError('USER_DEACTIVATED', 401, ...)`.
   - Use a tiny module-level `Map<string, { until: number; deletedAt: Date | null }>` with manual eviction; no LRU dep.
2. **`shared/chat/gateway.ts::gatewayAuthMiddleware`** — same lookup. Use `rawPrisma()` (no tenant scoping needed — userId is global-unique).
3. **`modules/auth/refresh`** — same check.

### 4.4 BE — service
1. **`listMembers(ctx, { includeDeleted })`** — return new fields. When `includeDeleted` is true (and ADMIN+), wrap the call in `runIncludeDeleted(...)`. Map the rows into the new `MemberDTO`.
2. **`updateMember(ctx, targetId, { name?, role? })`:**
   - Load the target via tenant-scoped `prisma()` (404 if not found).
   - Refuse self-target if changing `role` (allow self name-edit but route to `/users/me`).
   - Apply role-guard matrix (§2.4): OWNER promotion / demotion gated to OWNER actor; last-OWNER guard.
   - Update inside a tx.
   - Return updated DTO.
3. **`softDelete(ctx, targetId)`:**
   - Refuse self.
   - Last-OWNER guard.
   - Tx: `user.update({ where: { id }, data: { deletedAt: now, deletedByUserId: ctx.userId } })` + cache invalidation.
4. **`restore(ctx, targetId)`:**
   - Wrap in `runIncludeDeleted` to find the soft-deleted row.
   - 404 if not soft-deleted (or not found).
   - Tx: clear `deletedAt`/`deletedByUserId`. Email-uniqueness conflict possible if a fresh user was created with the same email — return 409 `EMAIL_TAKEN` if so; the user manual mentions it.
5. **Invite-accept revive logic** — in `auth/accept-invite` (or wherever invite acceptance lives): before creating a User, check via `runIncludeDeleted` for a soft-deleted row matching `(tenantId, email)`. If found, update (clear `deletedAt`, set role from invite, set new `passwordHash`). Else create.

### 4.5 BE — controller + routes + schema
1. **`schema.ts`** — `updateMemberSchema = z.object({ name?: z.string().trim().min(1).max(120), role?: z.enum(["OWNER","ADMIN","MEMBER"]) }).refine(...)`.
2. **`controller.ts`** — three new handlers (`updateMember`, `softDelete`, `restore`) + extend `list` to read `req.query.includeDeleted`.
3. **`routes.ts`:**
   ```ts
   usersRouter.get("/", ...requireTenant, asyncHandler(controller.list));
   usersRouter.patch("/:id", ...requireTenant, requireRole("ADMIN"),
     validate(updateMemberSchema, "body"), asyncHandler(controller.updateMember));
   usersRouter.delete("/:id", ...requireTenant, requireRole("ADMIN"),
     asyncHandler(controller.softDelete));
   usersRouter.post("/:id/restore", ...requireTenant, requireRole("ADMIN"),
     asyncHandler(controller.restore));
   ```

### 4.6 BE — tests
1. **`admin-edit.test.ts` (~6 cases):**
   - Happy: ADMIN edits MEMBER's name → 200, returned DTO has new name.
   - ADMIN edits MEMBER's role to ADMIN → 200.
   - ADMIN attempts MEMBER → OWNER promotion → 403 `CANNOT_INVITE_OWNER` (reuse the existing code).
   - OWNER demotes ADMIN → 200; ADMIN demotes OWNER → 403.
   - Self-role-edit → 422 `CANNOT_EDIT_SELF_ROLE`.
   - Last-OWNER demotion → 422 `LAST_OWNER_PROTECTED`.
2. **`admin-soft-delete.test.ts` (~6 cases):**
   - Happy: ADMIN deletes MEMBER → 204; subsequent `GET /users` doesn't include them.
   - Deleted user's old JWT → 401 `USER_DEACTIVATED`.
   - Self-delete → 422 `CANNOT_DELETE_SELF`.
   - Last-OWNER delete → 422 `LAST_OWNER_PROTECTED`.
   - Restore → 200; user can sign in again with old password.
   - Re-invite soft-deleted email → invite-accept revives the SAME id (deals/leads still attributed).
3. **Update existing `list-members.test.ts`** — assert the new fields are present; soft-deleted excluded by default; included with `?includeDeleted=1` for ADMIN+.

### 4.7 FE — TeamPage
1. **Route** `/settings/team` mounted in `router.tsx`. Sidebar adds "Team" link under Setup (ADMIN+ only via the existing `adminOnly` flag).
2. **Page layout:** dense table with columns: avatar (initials chip) · name · email · role badge · joined date · status (Active / Pending invite / Removed) · actions menu (3-dot).
3. **Filter tabs:** "Active" (default) / "Removed" (loads with `includeDeleted=1` and shows only `deletedAt !== null`).
4. **Actions menu:**
   - Active row: Edit · Remove
   - Removed row: Restore
5. **Edit dialog (`EditMemberDialog.tsx`):** name input + role select, with the role options disabled per the §2.4 matrix (computed against `useCurrentRole`). Show a hint line: "Only an OWNER can promote to OWNER", etc.
6. **Remove dialog (`RemoveMemberDialog.tsx`):** typed-confirm — must type the email to enable the destructive button. Shows red callout: "This person will be signed out and won't be able to access this workspace. Their existing deals/invoices/audit history stay attributed to them."
7. **Optimistic mutations:** edit + delete + restore all invalidate `["team","members"]` and the `includeDeleted` variant.

### 4.8 FE — hooks
1. `useUpdateMember()` — `PATCH /users/:id`; on success `queryClient.invalidateQueries(["team","members"])`.
2. `useSoftDeleteMember()` — `DELETE /users/:id`.
3. `useRestoreMember()` — `POST /users/:id/restore`.
4. `useMembers({ includeDeleted? })` — extend to pass the query param.

### 4.9 Docs
- Add a "Team management" section under "Account & team" in `user_manual.html`: how to view, edit, remove, restore. Note the OWNER demotion guard + the typed-confirm step.

## 5. Acceptance Verification
| AC | Proof |
|---|---|
| 1 — Active member list visible to ADMIN+ | `list-members.test.ts → "ADMIN sees full directory with new fields"`. Manual: log in as OWNER, click Team in sidebar → table renders rows. |
| 2 — Edit name + role with guards | `admin-edit.test.ts → all 6 cases`. Manual: open Edit dialog on a MEMBER → flip role to ADMIN → Save → toast + table updates. |
| 3 — Typed-confirm soft-delete | `admin-soft-delete.test.ts → "ADMIN deletes MEMBER"`. Manual: open Remove dialog → type wrong email → button stays disabled; type correct email → confirm → row disappears from Active filter. |
| 4 — Restore from Removed filter | `admin-soft-delete.test.ts → "Restore"`. Manual: switch tab to Removed → click Restore on the row → toast + row moves back to Active. |
| 5 — Last-OWNER guard | `admin-edit.test.ts + admin-soft-delete.test.ts` cover the 422 paths. Manual: with one OWNER and one ADMIN, attempt to demote the OWNER → inline error "Promote someone else to OWNER first". |

## 6. Definition of Done
**DB:** `deletedAt` + `deletedByUserId` on `users`; partial unique on `(tenant_id, email) WHERE deleted_at IS NULL`; migrations applied to dev + test.
**BE:** new `PATCH /users/:id`, `DELETE /users/:id`, `POST /users/:id/restore` endpoints; `GET /users?includeDeleted=1` flag; auth middleware + chat gateway both gate on `deletedAt`; invite-accept revives soft-deleted rows; ~12 new tests + every existing user/auth/chat test still green; ESLint + typecheck clean.
**FE:** `/settings/team` page with active/removed tabs, actions menu, edit dialog (with role-guard hints), typed-confirm remove dialog, restore action; sidebar entry under Setup (ADMIN+); existing leads-assignee picker still loads via `useMembers()` with no breakage; web typecheck clean.
**Ship:** `user_manual.html` "Team management" section · Postman folder updated with the 3 new entries · PR linked to Jira `15.1` with the soft-delete-vs-hard-delete + last-OWNER-guard rationale named in §7.

## 7. Notes / Decisions
- **Soft-delete, not hard-delete.** `User.id` is referenced by deals, invoices, audit log, payments, chat messages — hard-deleting either fails (Restrict) or silently corrupts attribution. Soft-delete keeps every reference valid; the row is just marked dead.
- **Last-OWNER guard, server-side, on every change.** The same SQL gates both delete and role-change-from-OWNER. Two bugs would have to align to lock a tenant out — and the FE can't bypass it.
- **Self-delete refused.** A footgun (instant lockout). Self-name-edit stays on `/users/me`; admin-edit endpoint refuses self-targets for role changes.
- **Auth middleware gates on `deletedAt`.** Without this, a soft-deleted user with a fresh JWT can keep using the app for 15 min. The DB roundtrip is cheap (1 indexed lookup) and cached for 60s. Same gate on the chat socket so an active connection drops on next handshake.
- **Re-inviting a soft-deleted email revives the same id.** Preserves their old deals/invoices/audit history rather than creating an orphan. Requires the invite-accept code path to look up via `runIncludeDeleted`.
- **Partial unique on `(tenant_id, email) WHERE deleted_at IS NULL`.** Lets a tenant have a "deleted Alice" + a "fresh Alice" if they really want; the revive path makes that the rare case.
- **No audit-log entry on user edits this story.** Adding `USER_UPDATED` / `USER_DELETED` action types is logical next-pass but expands scope. Today the audit module covers invoices + payments — extending it is its own ticket.
- **No "you were removed" courtesy email.** Future polish; the soft-delete flips the user out of the workspace cleanly without it.
- **Email change is out.** Re-verification flow + session invalidation = its own multi-week story.
- **`MemberDTO` extended is non-breaking.** Existing consumers (leads-assignee picker) read `{ id, name, email, role }`; new fields are additive.
- **Removed filter is opt-in.** ADMIN has to actively switch tabs to see soft-deleted rows. Active is the default — keeps the table tidy.
- **Typed-confirm for delete.** Matches the project's destructive-action pattern (Story 10.x trash); the user must type the target's email to enable the red button.
- **No bulk operations.** One-at-a-time. Bulk is its own UX (multi-select + bulk action bar).
- **No phone-number editing yet.** The `phoneNumber` column shipped in Story 13.1+13.2 for SMS; the profile UI to set it is future polish.
- **Sidebar entry placed under Setup.** Same group as Settings + Audit log; ADMIN+ only via the existing `adminOnly` flag.
- **The Dashboard's "Invite teammate" button stays.** It's a useful entry-point. The TeamPage gets its own "Invite" button at the top-right that opens the same dialog.
