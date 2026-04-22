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

**Jira ID:** `2.4` · **Epic:** Multi-Tenancy · **Priority / Points:** `P1 | 3`
**Title:** Tenant Settings (Profile, Logo, GSTIN)
**Description:** OWNER edits tenant-level settings (org name, GSTIN, address, logo). Used downstream by Invoice (GSTIN on PDF, logo in header, address as bill-from).
**Acceptance Criteria:**
- Given an OWNER, When they update GSTIN, Then format is validated (15 chars, official regex).
- Given a logo upload, When file > 2MB or non-image MIME, Then upload is rejected with a typed error.

---

## 2. Context Check
- **Deps:** 1.5 (`requireRole`) · 2.2+2.3 (`requireTenant` composition, ALS context). Tenant table already has `name/gstin/address/logoUrl/suspendedAt` columns.
- **Migrations:** none.
- **Env:** `UPLOADS_DIR=./uploads` · `UPLOADS_PUBLIC_BASE=/uploads` (added to `apps/api/src/shared/config.ts` + `.env.example`).
- **New infra:** `multer` (disk storage, 2MB limit, image-mime allowlist) · `express.static` mount for `/uploads` · multer-error → `AppError` mapper.
- **FE:** real `TenantSettings` page (replaces current `Placeholder`) with profile form + drag-drop `LogoDropzone` (preview + progress + delete).

## 3. Files to Touch
| Layer | Path |
|---|---|
| DB | none |
| API | `apps/api/src/modules/tenants/{service,controller,routes,schema}.ts` · `apps/api/src/shared/upload.ts` · `apps/api/src/shared/config.ts` · `apps/api/src/index.ts` (mount route + static) |
| Tests | `apps/api/src/modules/tenants/tenant-settings.test.ts` |
| Shared | `packages/shared-types/src/tenant.ts` (export from `index.ts`) |
| FE | `apps/web/src/features/settings/{pages/TenantSettings.tsx,api/useTenant.ts,api/useUpdateTenant.ts,api/useUploadLogo.ts,api/useDeleteLogo.ts,components/LogoDropzone.tsx,schema.ts}` · `apps/web/src/app/router.tsx` (wire real page) |
| Postman | `postman/crm-saas.postman_collection.json` — new EPIC 2 folder: Get Settings · Update Settings · Upload Logo · Delete Logo |

## 4. Implementation Steps
**BE:**
1. `shared-types/tenant.ts`: `gstinRegex = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$/` · `tenantUpdateSchema` (Zod: `name` 3–80 trim · `gstin` optional, empty-string OR regex · `address` optional ≤500) · `TenantSettings` DTO (id, name, gstin, address, logoUrl).
2. `shared/upload.ts`: multer disk storage → `UPLOADS_DIR`, stable filename `${tenantId}-logo.<ext>`, `limits.fileSize: 2 * 1024 * 1024`, `fileFilter` accepts `image/png|image/jpeg|image/webp`. Export `mapMulterError(err)` → throws `AppError('LOGO_TOO_LARGE', 422)` / `AppError('LOGO_BAD_MIME', 422)`.
3. `modules/tenants/service.ts`: `getSettings(ctx)` → `rawPrisma().tenant.findUnique({where:{id:ctx.tenantId}})` (Tenant is NOT in `TENANT_SCOPED_MODELS`) · `updateSettings(ctx,input)` → `rawPrisma().tenant.update(...)` · `setLogo(ctx,file)` → write file, update `logoUrl = `${UPLOADS_PUBLIC_BASE}/${filename}`` · `deleteLogo(ctx)` → `unlinkSync` (best-effort) + null `logoUrl`.
4. `modules/tenants/{controller,routes,schema}.ts`: `GET /` (any authed) · `PATCH /` (OWNER) · `POST /logo` (OWNER, `multer.single('logo')`, wrap to map errors) · `DELETE /logo` (OWNER). All `...requireTenant`.
5. `apps/api/src/index.ts`: `app.use(config.uploadsPublicBase, express.static(config.uploadsDir))` BEFORE `/api`; `app.use('/api/tenants', tenantsRoutes)`.

**FE:**
1. `features/settings/api/`: `useTenant` (GET, key `['tenant','settings']`) · `useUpdateTenant` (PATCH, optimistic on name/address, pessimistic on gstin) · `useUploadLogo` (FormData POST, axios onUploadProgress) · `useDeleteLogo` (DELETE).
2. `pages/TenantSettings.tsx`: Card → eyebrow "Workspace" / headline "Tenant Settings" / subhead. Profile form (RHF + zod from shared) with leading-icon inputs; `LogoDropzone` with current preview, drag-drop, progress bar, "Replace" / "Remove" buttons (typed-confirm dialog on remove). Sonner success/error on every action; field errors via `setError`.
3. `router.tsx`: `/settings/tenant` → real `TenantSettings`.

## 5. Acceptance Verification
| AC | Proof |
|---|---|
| 1 | `tenant-settings.test.ts::PATCH /tenants with malformed GSTIN → 422 VALIDATION_ERROR` and `valid 15-char GSTIN → 200, persisted via rawPrisma fetch`. |
| 2 | `tenant-settings.test.ts::POST /tenants/logo with 3MB png → 422 LOGO_TOO_LARGE` · `with text/plain → 422 LOGO_BAD_MIME` · `with 100KB png → 200, logoUrl set, file exists on disk`. |

## 6. Definition of Done
**BE:** 4 endpoints under `requireTenant` + `requireRole('OWNER')` (write) · GSTIN regex enforced · multer 2MB + image-mime · static serving live · multer→AppError mapping · 4+ new tests green · 52+ existing tests still green · ESLint clean.
**FE:** `TenantSettings` page replaces placeholder · profile form + dropzone with progress · sonner on every action · web typecheck clean.
**Ship:** Postman EPIC 2 folder added · API+web typecheck clean · PR linked to Jira `2.4`.

## 7. Notes / Decisions
- **Local disk for MVP;** S3/GCS deferred to P3+ when notification workers land. `UPLOADS_DIR` is git-ignored; static served by Express directly (good enough for single-container P1).
- **Tenant stays OUT of `TENANT_SCOPED_MODELS`:** lookup is by primary key already; the route gate (`requireRole('OWNER')` + `ctx.tenantId`) is the authority. Service uses `rawPrisma()` to avoid the extension's PK-vs-tenantId conflict.
- **Stable filename per tenant** (`${tenantId}-logo.<ext>`) so re-upload overwrites; on mime change, best-effort unlink old extension before writing new.
- **Multer errors are not `AppError`s** — `mapMulterError` translates them in the route handler so the global error middleware can render the standard envelope.
- **GSTIN regex** is the official 15-char format (2-digit state + 10-char PAN + 1-digit entity + `Z` + checksum); empty-string accepted so an OWNER can clear it.
