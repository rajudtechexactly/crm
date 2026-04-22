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

**Jira ID:** `3.3` · **Epic:** CRM — Leads & Contacts · **Priority / Points:** `P0 | 5`
**Title:** Contact CRUD (+ lead conversion + duplicate-email soft warning)
**Description:** Manage contacts (people attached to a company or lead). Optionally linked to a lead via `leadId`. Lead conversion auto-creates a contact and stamps the lead as converted (one-to-one).
**Acceptance Criteria:**
- Converting a lead via `POST /leads/:id/convert` auto-creates a contact carrying the lead's name/email/phone/company and links them both ways.
- Editing a contact updates `updated_at` (Prisma `@updatedAt`).
- Creating a contact whose email already exists in the same tenant returns **409 `DUPLICATE_CONTACT_EMAIL`** with `{ existingContactId, existingName }`; resending with `?force=true` creates anyway.

---

## 2. Context Check
- **Deps:** 2.2+2.3 (tenant ctx + extension), 1.5 (RBAC), 3.1+3.2+3.4 (Lead model exists).
- **Migrations:** `add_contacts` — `Contact` model + nullable `Lead.convertedContactId` (`@unique`) for the 1:1 link back from lead → contact.
- **Env:** none.
- **New infra:** `Contact` added to `TENANT_SCOPED_MODELS` · soft-duplicate guard in service · `convert` action on the leads service that wraps create-contact + lead-update in one tx.
- **FE:** new `Contacts` route + sidebar nav · list + create dialog + drawer (mirror leads UX) · `DuplicateContactWarningDialog` (used by Create dialog when API returns 409) · "Convert to contact" CTA in `LeadDrawer` (success → toast + navigate to the new contact).

## 3. Files to Touch
| Layer | Path |
|---|---|
| DB | `packages/db/prisma/schema.prisma` (add `Contact` + `Lead.convertedContactId`) · `packages/db/prisma/migrations/<ts>_add_contacts/migration.sql` |
| Shared | `packages/shared-types/src/contact.ts` (export from `index.ts`) — `contactCreateSchema`, `contactUpdateSchema`, `contactListQuerySchema`, `Contact` DTO, `DuplicateContactError` payload |
| API | `apps/api/src/shared/db.ts` (register `"Contact"`) · `apps/api/src/modules/contacts/{schema,service,controller,routes}.ts` · `apps/api/src/modules/leads/{service,controller,routes}.ts` (add `convert`) · `apps/api/src/app.ts` (mount `/contacts`) |
| Tests | `apps/api/src/modules/contacts/{contact-crud,contact-duplicate-warning,contact-isolation}.test.ts` · `apps/api/src/modules/leads/lead-convert.test.ts` |
| FE | `apps/web/src/features/contacts/{api/{useContacts,useContact,useCreateContact,useUpdateContact,useDeleteContact}.ts,pages/ContactsListPage.tsx,components/{CreateContactDialog,ContactDrawer,DuplicateContactWarningDialog}.tsx,schema.ts}` · `apps/web/src/features/leads/{api/useConvertLead.ts,components/LeadDrawer.tsx}` (Convert CTA) · `apps/web/src/app/{router,Sidebar}.tsx` |
| Postman | EPIC 3 folder: Create / List / Get / Update / Delete Contact · Convert Lead |

## 4. Implementation Steps
**BE:**
1. **Schema + migration**: `Contact { id, tenantId, name (1–120), email?, phone?, company?, leadId? @relation Lead, createdByUserId, notes? (≤2000), createdAt, updatedAt }`. Add `Lead.convertedContactId String? @unique` + relation. Indexes: `(tenantId,name)`, `(tenantId,email)`, `(tenantId,leadId)`. Run `prisma migrate dev --name add_contacts` against dev DB then `prisma migrate deploy` against `crm_test`.
2. **shared-types/contact.ts**: `contactCreateSchema` (name required; email/phone/company optional, empty-string clears), `contactUpdateSchema = .partial()`, `contactListQuerySchema` (paging + `q` + `leadId?`), `Contact` DTO, response shape for the duplicate error.
3. **shared/db.ts**: add `"Contact"` to `TENANT_SCOPED_MODELS`.
4. **contacts/service.ts**: `create(ctx,input,{force})` — if `email` set and not `force`, look up existing by `(tenantId,email)` via auto-scoped `findFirst`; if found, throw `AppError("DUPLICATE_CONTACT_EMAIL", 409, message, [{ field:"email", message:"…" }])` with `details.existingContactId` and `existingName` smuggled via a typed extra field on `AppError` (extend `AppError` to accept `meta?`). `byId`, `list` (q ILIKE on name/email/phone, optional `leadId`), `update`, `remove`.
5. **leads/service.ts** add `convert(ctx,leadId)`: in one tx — load lead (404 cross-tenant), 409 if `convertedContactId != null`, create `Contact` from lead fields (skip duplicate check — conversion is intentional), set `lead.convertedContactId = contact.id` + `status = QUALIFIED`. Return `{ contact, lead }`.
6. **routes**: contacts CRUD under `...requireTenant` (delete `requireRole('ADMIN')`); `POST /leads/:id/convert` under `...requireTenant`. Mount `/contacts` in app.ts.
7. **Tests**: contact-crud (create/list/get/update/delete + 400 bad payload + `updated_at` advances on edit), contact-duplicate-warning (dup → 409 with meta; `?force=true` → 201), contact-isolation (tenant A → 404 on B's contact), lead-convert (creates contact + flips status + links both ways; second call → 409 `LEAD_ALREADY_CONVERTED`).

**FE:**
1. **Hooks**: 5 contact mutations + queries mirroring leads. `useConvertLead` calls `POST /leads/:id/convert` and invalidates both `['leads','list']` and `['contacts','list']`.
2. **`ContactsListPage`**: eyebrow→headline→subhead, search input + "+ New contact", table (Name·Email·Phone·Company·Lead?·Created), hover rows, server-paginated, skeleton + illustrated empty state.
3. **`CreateContactDialog`**: RHF + zod. On 409 `DUPLICATE_CONTACT_EMAIL`, swap to `<DuplicateContactWarningDialog>` showing the existing contact (View / Cancel / Create anyway → re-submit with `?force=true`).
4. **`ContactDrawer`**: same shape as `LeadDrawer` — view/edit fields, lead link chip if any, delete with typed-confirm (ADMIN+).
5. **`LeadDrawer`**: add "Convert to contact" button (disabled if `lead.convertedContactId != null`, shows linked contact instead). On click → mutate, sonner success, navigate to `/contacts?highlight=<newId>`.
6. **Router + Sidebar**: `/contacts` → `ContactsListPage`; new sidebar nav item under Workspace (icon `Contact2`).

## 5. Acceptance Verification
| AC | Proof |
|---|---|
| 1 | `lead-convert.test.ts::POST /leads/:id/convert → 200 { contact, lead }; contact.tenantId/name/email match; lead.convertedContactId == contact.id; lead.status == "QUALIFIED"`. |
| 2 | `contact-crud.test.ts::PATCH /contacts/:id → row.updatedAt > row.createdAt` (capture timestamps before/after; assert delta). |
| 3 | `contact-duplicate-warning.test.ts::POST /contacts with same email → 409 DUPLICATE_CONTACT_EMAIL with { existingContactId, existingName }; with ?force=true → 201`. |

## 6. Definition of Done
**BE:** schema + migration applied to dev + `crm_test` · `Contact` registered in `TENANT_SCOPED_MODELS` · 5 contact endpoints + `POST /leads/:id/convert` shipped · all new tests + isolation green · 98+ existing tests still green · ESLint clean.
**FE:** Contacts list/create/edit/delete works · duplicate-warning dialog flows correctly · `LeadDrawer` Convert CTA creates + links + navigates · Contacts nav item · sonner everywhere · web typecheck clean.
**Ship:** Postman EPIC 3 folder updated (5 contact + 1 convert) · API+web typecheck clean · PR linked to Jira `3.3`.

## 7. Notes / Decisions
- **Duplicate is a 409, not a 200-with-warning** — gives the FE a clear branching point and a clean override (`?force=true`). Server stays the source of truth; FE doesn't have to decide what counts as a duplicate.
- **`AppError.meta`** — extend `AppError` to carry an opaque `meta?: Record<string, unknown>` for cases like this (existingContactId/existingName). Errs render through the existing global handler unchanged.
- **Lead → Contact is 1:1** — `Lead.convertedContactId @unique` enforces it at the DB level; the service throws `LEAD_ALREADY_CONVERTED` (409) on the second call rather than silently returning the existing contact.
- **Contacts NOT auto-deduped on import** — we surface duplicates per-create only. Bulk import (later story) can add a stricter dedupe pass with merge UI.
- **Conversion does NOT delete the lead** — the lead row stays for pipeline history; FE just badges it as "Converted → <contact name>".
