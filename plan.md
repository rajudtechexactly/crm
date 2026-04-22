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

**Jira ID:** `4.4 + 4.6` · **Epic:** Invoice (Basic) · **Priority / Points:** `P0 | 8`
**Title:** Invoice PDF Generation + Email Sending
**Description:** Render a GST-compliant invoice PDF (tenant logo, GSTIN, line items, CGST/SGST or IGST split) on demand, and a Send action that emails the PDF to the customer and atomically flips `DRAFT → SENT`. Send is transactional — render-or-enqueue failure ⇒ status stays `DRAFT`, the user sees the error and can retry.
**Acceptance Criteria:**
- `GET /invoices/:id/pdf` streams a PDF (`Content-Type: application/pdf`).
- When `tenant.logoUrl` is set, the rendered PDF embeds the logo in the header.
- `POST /invoices/:id/send` on a DRAFT enqueues an email with the PDF attached AND flips status → SENT + stamps `sentAt` (single tx).
- If render or enqueue fails, status stays DRAFT and the response is a typed `AppError` (no partial state).
- Sending an already-SENT invoice → `409 INVOICE_ALREADY_SENT`. Customer with no email → `422 CUSTOMER_EMAIL_REQUIRED`.

---

## 2. Context Check
- **Deps:** 4.1+4.3 (Invoice CRUD), 4.2 (GST breakdown shows on PDF), 2.4 (tenant logo via Cloudinary), email outbox (Story 6.x).
- **Migrations:** none — `Invoice.status`, `sentAt`, `customerSnapshot` already exist.
- **Env:** none.
- **New infra:** `@react-pdf/renderer` package · `modules/invoices/pdf/{template,renderer}` · `EmailTransport.send` accepts an optional `attachments[]` (NodeMailer + Memory transports) · `templates.ts` adds `invoice-sent` template (subject + brief body) · service `renderPdf(ctx,id) → Buffer` and `send(ctx,id) → Invoice` (single tx: enqueue outbox row WITH base64 PDF on payload, flip status → SENT, stamp `sentAt`).
- **FE:** `Download PDF` + `Send invoice` buttons on `InvoiceFormPage` toolbar (Send only when DRAFT + customer has email) · `SendInvoiceDialog` confirm step ("Send INV-2026-0001 to alice@example.com?") · status pill auto-refreshes after send.

## 3. Files to Touch
| Layer | Path |
|---|---|
| DB | none |
| API | `apps/api/package.json` (+ `@react-pdf/renderer`) · `apps/api/src/shared/email/{EmailTransport,EmailWorker,EmailService,templates}.ts` (attachments support + `invoice-sent` template) · `apps/api/src/modules/invoices/pdf/{template.tsx,renderer.ts}` · `apps/api/src/modules/invoices/{service,controller,routes}.ts` (add `renderPdf` / `send`) |
| Tests | `apps/api/src/modules/invoices/{invoice-pdf,invoice-send}.test.ts` |
| FE | `apps/web/src/features/invoices/api/useSendInvoice.ts` · `apps/web/src/features/invoices/components/SendInvoiceDialog.tsx` · `apps/web/src/features/invoices/pages/InvoiceFormPage.tsx` (toolbar buttons + send dialog wiring + auto-refresh) |
| Postman | EPIC 4: `Download invoice PDF` (binary), `Send invoice` |

## 4. Implementation Steps
**BE:**
1. **Install** `@react-pdf/renderer` (~5 MB, no Chromium needed; renders directly to a Node `Buffer`).
2. **`shared/email/EmailTransport.ts`**: extend `send` signature with optional `opts: { attachments?: Array<{ filename, content: Buffer, contentType: string }> }`. NodemailerTransport forwards to `transporter.sendMail({ ..., attachments })`. ConsoleTransport logs filenames + sizes. MemoryTransport captures the array on `.sent[i].attachments` so tests can assert.
3. **`shared/email/templates.ts`**: new `invoice-sent` template (`{ invoiceNumber, customerName, totalFormatted, tenantName }`). Brief HTML — the PDF is the actual document.
4. **`shared/email/EmailService.enqueue`** signature gains optional `attachmentsBase64`; written into the outbox row's `payload.attachments` (array of `{filename, contentBase64, contentType}`). **`EmailWorker`** decodes base64 → Buffer just before calling `transport.send`.
5. **`invoices/pdf/template.tsx`**: React-PDF `Document → Page (A4)` with header (`<Image src={logoUrl}/>` if set, else just tenant name), invoice meta (number, status pill, issue/due dates), customer block (name, address, GSTIN + state name), line-items table (Description / Qty / Unit / Tax % / Line total), totals box (Subtotal · CGST/SGST or IGST · **Total** in bold), notes footer. All money via shared `formatRupees`.
6. **`invoices/pdf/renderer.ts`**: `renderInvoicePdf(invoice, tenant): Promise<Buffer>` — calls `pdf(<InvoicePDF .../>).toBuffer()`.
7. **`invoices/service.ts`** new functions:
   - `renderPdf(ctx, id) → Buffer` — load invoice (404 cross-tenant via auto-scope), load tenant via `rawPrisma()`, call renderer.
   - `send(ctx, id) → Invoice` — load invoice; if `status !== 'DRAFT'` → `409 INVOICE_ALREADY_SENT`; if `!customerSnapshot.email` → `422 CUSTOMER_EMAIL_REQUIRED`; render PDF; in single tx: `emailService.enqueue('invoice-sent', email, payload, { client: tx, attachmentsBase64: [...] })`, then `invoice.update({ status: 'SENT', sentAt: now })`. Return updated DTO.
8. **`invoices/controller.ts`**: `pdf` handler streams the buffer with `Content-Type: application/pdf` + `Content-Disposition: inline; filename="<number>.pdf"`. `send` returns the updated DTO.
9. **`invoices/routes.ts`**: `GET /:id/pdf` (any authed) · `POST /:id/send` (any authed). Both `...requireTenant`.
10. **Tests**:
    - `invoice-pdf.test.ts` — GET returns 200 with `application/pdf`, body length > 1000; cross-tenant 404; tenant.logoUrl set → render path includes the URL (assert via tenant fetch + smoke check on the buffer).
    - `invoice-send.test.ts` — DRAFT → 200, status=SENT, sentAt set, outbox row exists with `payload.attachments[0].contentType === 'application/pdf'`; **drain outbox** → memory transport's last message has the attachment + recipient = customer email; second send → 409; customer w/o email → 422; render-failure path → status stays DRAFT (tests use a forced renderer mock or invoice-no-tenant-GSTIN scenario).

**FE:**
1. **`useSendInvoice`** mutation — POST `/invoices/:id/send`, on success `setQueryData(['invoices','detail',id], ...)` so the status pill updates immediately + invalidate the list.
2. **`SendInvoiceDialog`** — confirm-with-context dialog: "Send `<number>` to `<customer.email>`?" + the totals summary + primary "Send now" button. Disabled when customer has no email (with explanatory text + link to add it).
3. **`InvoiceFormPage`** sticky toolbar: when invoice exists, add `Download PDF` (outline button → opens `/api/invoices/:id/pdf` in a new tab) and `Send` (primary → opens `SendInvoiceDialog`). Send hidden / disabled once status ≠ DRAFT (a "Sent on …" timestamp shows instead).

## 5. Acceptance Verification
| AC | Proof |
|---|---|
| 1 | `invoice-pdf.test.ts::GET /invoices/:id/pdf → 200, Content-Type=application/pdf, body.length > 1000`. |
| 2 | `invoice-pdf.test.ts::tenant.logoUrl set → renderer path traverses the URL (asserted via stubbed image fetch + non-empty buffer)`. |
| 3 | `invoice-send.test.ts::DRAFT → 200; row.status=SENT, sentAt set; outbox row has the PDF attachment; drain → memoryTransport.sent.last has the attachment`. |
| 4 | `invoice-send.test.ts::forced render failure → 5xx; row.status still DRAFT; no outbox row created`. |
| 5 | `invoice-send.test.ts::send already-SENT → 409 INVOICE_ALREADY_SENT`; customer w/o email → 422 CUSTOMER_EMAIL_REQUIRED. |

## 6. Definition of Done
**BE:** PDF endpoint streams correctly · send endpoint flips status atomically with the outbox enqueue · attachments flow through transport (NodeMailer + memory) · all 5 ACs proven · cross-tenant isolation green on both endpoints · 155+ existing tests still green · ESLint clean.
**FE:** Download PDF opens in new tab · Send confirm dialog with customer email + totals · status pill auto-refreshes to SENT post-send · Send hidden once status ≠ DRAFT · sonner on every action · web typecheck clean.
**Ship:** Postman EPIC 4 + 2 requests · API+web typecheck clean · PR linked to Jira `4.4+4.6`.

## 7. Notes / Decisions
- **`@react-pdf/renderer` over Puppeteer** — declarative React API, ~5 MB, no Chromium download. Loses some HTML/CSS fidelity but invoice templates don't need it.
- **Single-tx send: enqueue + status-flip atomically** — render is sync, so a render failure aborts before the tx; an enqueue failure rolls back the SENT flip. AC4 is satisfied without compensation logic.
- **PDF base64'd onto the outbox payload** — predictable retries (worker re-sends the same bytes). ~33% size bloat per row, fine at P1 scale; later we can store on Cloudinary and put a URL on the payload.
- **Re-rendering at delivery would let post-enqueue edits leak to the customer**, which is wrong for a sent invoice. Snapshot-on-enqueue is the safer default.
- **Send idempotency via the 409**, not a DB unique constraint — status already gates the transition (DRAFT → SENT only).
