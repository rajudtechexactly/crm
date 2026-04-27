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

**Jira ID:** `12.5` · **Epic:** Chat System (Phase 3) · **Priority / Points:** `P2 | 5`
**Title:** File Attachments + Voice Chat + Emojis
**Description:** Upload images/PDFs; stored in Cloudinary, link shared in message.
**Acceptance Criteria:**
- AC1 — Given a 5MB file, When uploaded, Then the Cloudinary URL is returned and embedded in the message.
- AC2 — Given a >10MB file, When uploaded, Then 413 is returned.

---

## 2. Context Check
- **Three features in the title; only one (file attachments) has ACs + a coherent 5 SP shape.** The description only talks about uploads; the ACs only test uploads. **Voice chat** is a 21+ SP undertaking (WebRTC peer connections, signaling server, ICE/STUN/TURN, media stream UI, browser permissions UX, fallback polling) — it cannot honestly fit alongside a 5 SP attachment feature. **Emojis** is small enough to bundle (~1 SP) and lifts the chat UX visibly. This plan ships **attachments + a small emoji picker**; voice chat gets a stub note in §7 spelling out why it's a separate epic.
- **What exists going in.**
  - **Cloudinary file storage** is already wired in `shared/storage/FileStorage.ts` (Story 2.4 — tenant logo). The interface has one method (`uploadLogo`); we generalize it by adding a second method (`uploadChatAttachment`) that stores under a different folder + returns the URL + bytes + width/height (when image). The `MemoryFileStorage` test mock gets a parallel method.
  - **Multer** is already wired in `shared/upload.ts` with two existing presets (`logoUpload`, `csvUpload`). Adding a third (`chatAttachmentUpload`) follows the same shape: memory storage + size limit + fileFilter on mime type.
  - **`Message` model** has `body: VarChar(4000)` and no attachment fields. We add four nullable columns: `attachment_url`, `attachment_mime_type`, `attachment_name`, `attachment_size_bytes`. Plus `attachment_width` + `attachment_height` for inline image rendering. Single attachment per message — multi-attachment is a future normalize-to-table change if/when we feel the pain.
  - **Chat send endpoint** today validates `body: z.string().min(1).max(4000)`. Needs to allow body to be empty when an attachment is present, AND allow attachment to be absent when body is present. New constraint: at least one of (body, attachment) must be present.
- **Two-step upload flow — the right shape, vs one-shot multipart-send.** Two paths considered:
  - **A)** One multipart `POST /chat/conversations/:id/messages` request with the file inline. Simpler client-side; one HTTP roundtrip.
  - **B)** Separate `POST /chat/uploads` (multipart) → returns `{ url, mimeType, name, sizeBytes, width?, height? }` → then the existing `POST /chat/conversations/:id/messages` (JSON) accepts the attachment fields.
  - **Going with B.** Reasons: (1) the upload can fail or be slow on flaky networks; the user shouldn't lose their typed body if the upload errors halfway through, (2) the message-send endpoint stays JSON (axios interceptor unchanged; WS emit shape unchanged), (3) re-using the same `/chat/uploads` endpoint for future "drag image into composer" UX is trivial without touching the message routes, (4) the upload is tenant-scoped via `requireTenant` but doesn't need a `conversationId` — we can pre-upload before the user picks a destination.
- **Validation matrix.**
  - Allowed mime types: `image/png`, `image/jpeg`, `image/webp`, `image/gif`, `application/pdf`. The story says "images/PDFs" — this is a tight list. Any other type → 422 `ATTACHMENT_BAD_MIME`.
  - Size cap: `MAX_CHAT_ATTACHMENT_BYTES = 10 * 1024 * 1024` (10 MB). Multer's `LIMIT_FILE_SIZE` → mapped to **HTTP 413 Payload Too Large** with code `ATTACHMENT_TOO_LARGE` (per AC2 verbatim — 413 not 422). The other two existing presets return 422; this one is the exception, mandated by the spec.
  - Filename sanitization: store the original name (capped at 255 chars) on the message row for display; the public_id Cloudinary uses is derived (`crm-saas/chat/{tenantId}/{messageId-or-uploadId}`) so we never bake user-controlled filenames into URLs.
- **Cloudinary `resource_type`.** `image` for images; `raw` for PDFs (Cloudinary treats PDFs as raw assets unless you opt into PDF-as-image transformations — which we don't need). Single helper picks the resource type from the mime.
- **DB shape — denormalized columns on `messages`, not a join table.**
  ```prisma
  model Message {
    // ... existing fields ...
    body                  String   @db.VarChar(4000)  // becomes effectively-nullable via service-side rules
    attachmentUrl         String?  @map("attachment_url")
    attachmentMimeType    String?  @map("attachment_mime_type") @db.VarChar(100)
    attachmentName        String?  @map("attachment_name") @db.VarChar(255)
    attachmentSizeBytes   Int?     @map("attachment_size_bytes")
    attachmentWidth       Int?     @map("attachment_width")
    attachmentHeight      Int?     @map("attachment_height")
  }
  ```
  - `body` stays NOT NULL at the DB level (we set it to "" when attachment-only, which is cheaper than a nullable column + NULLs everywhere in code). Service guard rejects `body === "" && !attachment`.
  - Six new columns, all nullable, no new indexes. Image dimensions enable the FE to render `<img>` without layout shift before the asset loads.
- **Emoji picker (small bonus matching the title).**
  - Plain CSS-only picker — no `emoji-mart` dep (~150 KB). A 60-emoji curated grid covering the most-used Unicode emoji (smileys, hands, hearts, common reactions). Smile-icon button next to the paperclip in the composer; click opens a popover; click an emoji inserts it at the textarea's cursor.
  - Browser native picker (Win+. / Ctrl+Cmd+Space) keeps working — this is just a friendlier always-available alternative.
  - **No message reactions** in this story (👍 emoji as a reaction tag on a message). Reactions need a `MessageReaction` table + per-reaction WS events + UI affordance. Future story.
- **FE rendering of attachments in the bubble.**
  - **Image:** `<img src={url} class="rounded-lg max-w-[400px] max-h-[400px]" loading="lazy" />` with `width`/`height` attrs from the DB (avoids cumulative layout shift). Click → opens in new tab. No lightbox this story.
  - **PDF:** small "card" — paperclip icon + `attachmentName` + size formatted (`1.2 MB`) + a download icon. Click → opens the URL in a new tab; the browser handles PDF preview natively.
  - The `body` (if any) renders ABOVE the attachment in the bubble. Layout: text first, then the attachment block.
- **WS event shape.** No change — `chat:message:new` just carries the new attachment fields on the existing payload. Receivers' `MessageBubble` re-renders with the attachment block when present.
- **Out of scope:**
  - **Voice chat (audio calls / voice messages).** Either interpretation is a multi-week build:
    - *Audio calls* = WebRTC peer connections + signaling server (the existing Socket.IO gateway can carry the SDP/ICE exchange but the media path needs STUN/TURN servers, ICE candidate handling, browser mic permissions, peer connection state machine, in-call UI, screen-share later). 21+ SP minimum.
    - *Voice messages* (record audio, upload like a file, recipient plays it back) = MediaRecorder API + a player component + the same upload pipeline as files. Smaller (~5 SP) but still its own story because the recording UX deserves design attention.
  - **Multiple attachments per message.** Single attachment now; normalize to a `MessageAttachment` table when we feel the constraint.
  - **Drag-and-drop into the message thread.** Future polish — the paperclip picker covers the AC.
  - **Inline video / audio file rendering.** Out — only image and PDF this story.
  - **PDF first-page thumbnail** (Cloudinary can transform PDFs to images). Out; the file card is enough.
  - **Lightbox / image gallery.** Out; click-to-open-in-new-tab is the MVP.
  - **Server-side virus scanning.** Cloudinary doesn't scan; ClamAV-or-similar is its own infra story. Acceptable risk for an internal-team chat used by tenant employees.
  - **Per-tenant storage quotas.** Out — Cloudinary's per-tenant subdir makes accounting easy when we need it.
  - **Attachment delete cascade** (when a message is deleted, delete the Cloudinary asset). Messages don't have a delete endpoint yet (chat is append-only). Tackle when delete lands.
  - **Message reactions.** Out — needs its own table + event flow.
  - **Custom emoji upload.** Way out.
  - **Image compression before upload** (browser-side resize). Out — the 10MB cap is the gate. If users complain about long uploads, add it as polish.
  - **Drag-paste-from-clipboard image upload.** Out; paperclip picker is the MVP.

## 3. Files to Touch
| Layer | Path |
|---|---|
| DB | `packages/db/prisma/schema.prisma` (+ 6 nullable attachment columns on `Message`) · `packages/db/prisma/migrations/<ts>_chat_attachments/migration.sql` |
| API (modify) | `apps/api/src/shared/storage/FileStorage.ts` (`uploadChatAttachment` method on `FileStorage` + `CloudinaryStorage` + `MemoryFileStorage`) · `apps/api/src/shared/upload.ts` (`chatAttachmentUpload` multer preset + `mapChatAttachmentMulterError` returning **413** for size; `MAX_CHAT_ATTACHMENT_BYTES` + `ALLOWED_CHAT_ATTACHMENT_MIME` constants) · `apps/api/src/modules/chat/schema.ts` (relax `sendMessageBodySchema`: body min 0; require at-least-one-of `body \| attachment`) · `apps/api/src/modules/chat/service.ts` (`send` accepts attachment fields + writes them on the row; `toMessageDto` includes them) · `apps/api/src/modules/chat/controller.ts` (new `uploadAttachment` handler; existing `send` accepts the new body fields) · `apps/api/src/modules/chat/routes.ts` (POST `/chat/uploads` with `chatAttachmentUpload.single("file")` middleware) |
| Shared types | `packages/shared-types/src/chat.ts` (`ChatMessage` gains 6 attachment fields all `\| null`; new `ChatAttachmentUploadResult` shape returned by `/chat/uploads`) |
| API tests | `modules/chat/chat-attachments.test.ts` (~5 cases: 5MB image upload returns Cloudinary URL → embed in send → DB row carries it; >10MB → 413; bad mime → 422; send with neither body nor attachment → 422; image attachment dimensions captured on response) |
| FE (new) | `apps/web/src/features/chat/api/useUploadAttachment.ts` (multipart POST `/chat/uploads`) · `apps/web/src/features/chat/components/AttachmentChip.tsx` (preview chip in the composer for the picked file) · `apps/web/src/features/chat/components/AttachmentInBubble.tsx` (renders inline image OR PDF file card inside `MessageBubble`) · `apps/web/src/features/chat/components/EmojiPicker.tsx` (small popover with a curated 60-emoji grid; inserts at cursor) |
| FE (modify) | `apps/web/src/features/chat/components/MessageComposer.tsx` (paperclip + smile buttons; file picker → upload → attach; emoji picker → insert) · `apps/web/src/features/chat/components/MessageBubble.tsx` (renders `<AttachmentInBubble>` when message has attachment) · `apps/web/src/features/chat/api/useSendMessage.ts` (POST body includes the attachment fields) |
| Postman | EPIC 12 — new `Upload chat attachment` (multipart) + updated `Send message` body example showing attachment fields |

## 4. Implementation Steps

**DB:**
1. **Schema** — add the six nullable attachment columns to `Message`. No new indexes (we don't query by attachment fields).
2. **Migration** `<ts>_chat_attachments` — six `ALTER TABLE messages ADD COLUMN ... NULL`. Backwards-compatible: existing rows have NULLs; readers tolerate NULLs.

**BE — storage:**
1. **`FileStorage` interface** — add a third method:
   ```ts
   uploadChatAttachment(input: {
     buffer: Buffer;
     mimeType: string;
     tenantId: string;
     uploadId: string; // uuid for the public_id
   }): Promise<{
     url: string;
     publicId: string;
     bytes: number;
     width: number | null;
     height: number | null;
   }>;
   ```
2. **`CloudinaryStorage`** — `resource_type` = `image` for `image/*`, `raw` for `application/pdf`. `public_id` = `crm-saas/chat/{tenantId}/{uploadId}`. No `overwrite: true` (each upload gets a fresh id; we never re-upload to the same public_id). Returns the secure URL + bytes from Cloudinary's response + width/height (NULL for PDFs).
3. **`MemoryFileStorage`** — synthesizes a fake URL `memory://chat/{tenantId}/{uploadId}` + records the call so tests can assert.

**BE — upload middleware:**
1. **`shared/upload.ts`** — append:
   ```ts
   export const ALLOWED_CHAT_ATTACHMENT_MIME = [
     "image/png", "image/jpeg", "image/webp", "image/gif",
     "application/pdf",
   ] as const;
   export const MAX_CHAT_ATTACHMENT_BYTES = 10 * 1024 * 1024;
   // ...
   export const chatAttachmentUpload = multer({
     storage: memoryStorage,
     limits: { fileSize: MAX_CHAT_ATTACHMENT_BYTES, files: 1 },
     fileFilter: chatAttachmentFileFilter,
   });
   export function mapChatAttachmentMulterError(err: unknown): AppError {
     if (err instanceof MulterError && err.code === "LIMIT_FILE_SIZE") {
       return new AppError("ATTACHMENT_TOO_LARGE", 413,  // ← AC2: 413, not 422
         `Attachment must be ${MAX_CHAT_ATTACHMENT_BYTES / 1024 / 1024} MB or smaller`);
     }
     // ... shape mirrors the existing mapMulterError + mapCsvMulterError
   }
   ```
2. **AppError + global error handler** — verify it honors the 413 status. If not, add a tiny mapping in `errorHandler.ts` so the response really is `413 Payload Too Large` (not 500).

**BE — chat module:**
1. **`schema.ts::sendMessageBodySchema`** — change to:
   ```ts
   export const sendMessageBodySchema = z.object({
     body: z.string().trim().max(4000).optional().default(""),
     attachmentUrl: z.string().url().optional(),
     attachmentMimeType: z.string().max(100).optional(),
     attachmentName: z.string().max(255).optional(),
     attachmentSizeBytes: z.number().int().positive().optional(),
     attachmentWidth: z.number().int().positive().nullable().optional(),
     attachmentHeight: z.number().int().positive().nullable().optional(),
   }).refine(
     (v) => v.body.length > 0 || !!v.attachmentUrl,
     { message: "Message must have a body or an attachment", path: ["body"] },
   ).refine(
     (v) => !v.attachmentUrl || (!!v.attachmentMimeType && !!v.attachmentName && !!v.attachmentSizeBytes),
     { message: "Attachment requires url + mimeType + name + sizeBytes", path: ["attachmentUrl"] },
   );
   ```
2. **`service.ts::send`** — pass the attachment fields through to the `tx.message.create({ data: ... })` call. `toMessageDto` returns them all (or null).
3. **`service.ts::MESSAGE_SELECT`** — add the six attachment columns.
4. **`controller.ts::uploadAttachment`** (new) — pulls `req.file` from multer, calls `fileStorage().uploadChatAttachment({ buffer, mimeType, tenantId, uploadId: randomUUID() })`, returns:
   ```ts
   ok(res, {
     url, mimeType: req.file.mimetype, name: req.file.originalname,
     sizeBytes: result.bytes, width: result.width, height: result.height,
   });
   ```
5. **`routes.ts`** — `POST /uploads` with `chatAttachmentUpload.single("file")` + `mapChatAttachmentMulterError` wrapper. Mounted under the existing `requireTenant` chain.

**Tests (`chat-attachments.test.ts`, ~5 cases):**
1. **AC1 — happy path:** POST `/chat/uploads` with a 5MB synthetic image buffer → 200 with `{ url, mimeType, name, sizeBytes, width, height }`. Then POST `/chat/conversations/:id/messages` with the attachment fields → 201; assert `message.findUnique` returns a row with `attachment_url` populated.
2. **AC2 — too large:** POST with an 11MB buffer → status **413** + code `ATTACHMENT_TOO_LARGE`. No row in storage's `uploaded` log.
3. **Bad mime:** POST a 1KB `text/csv` → 422 + code `ATTACHMENT_BAD_MIME`.
4. **Send guard — neither body nor attachment:** `POST /messages` with `{}` → 400 (Zod refine rejects).
5. **Image dimensions captured:** synthetic 50×50 PNG → upload response carries `width: 50, height: 50` (memory mock returns parsed-from-buffer dims).

**FE — upload hook:**
1. **`useUploadAttachment.ts`** — `useMutation`:
   ```ts
   async function upload(file: File) {
     const fd = new FormData();
     fd.append("file", file);
     const res = await api.post("/chat/uploads", fd, {
       headers: { "Content-Type": "multipart/form-data" },
     });
     return res.data;
   }
   ```

**FE — composer:**
1. **`MessageComposer.tsx`** — add three new state slots: `pickedFile: File | null`, `uploadResult: ChatAttachmentUploadResult | null`, `isUploading: boolean`. New paperclip button next to Send → opens a hidden `<input type="file" accept="image/*,application/pdf">` → on change: stash the file, fire `useUploadAttachment` → on success: show `<AttachmentChip file=... onRemove=...>` above the textarea.
2. **Send wiring** — `submit()` builds the body to include `attachmentUrl`, `attachmentMimeType`, `attachmentName`, `attachmentSizeBytes`, `attachmentWidth`, `attachmentHeight` if `uploadResult` is set. After successful send, clear the picked file + upload result.
3. **Disable Send while uploading** — `disabled={(!body.trim() && !uploadResult) || isUploading || send.isPending}`.

**FE — emoji picker:**
1. **`EmojiPicker.tsx`** — popover with a 6×10 grid of curated emoji (smileys, hands, hearts, common reactions). Pure CSS + emoji unicode chars (no images). On click → `onSelect(char)`.
2. **Composer integration** — Smile button next to the paperclip; clicking opens the picker; selecting inserts at the textarea's current cursor position via `setSelectionRange`.

**FE — bubble:**
1. **`AttachmentInBubble.tsx`** — props `{ message }`; returns null if no `attachmentUrl`. Switches on `attachmentMimeType.startsWith("image/")`:
   - **Image:** `<a href={url} target="_blank"><img src={url} width={attachmentWidth ?? undefined} height={attachmentHeight ?? undefined} className="block rounded-lg max-w-[360px] max-h-[360px] object-contain" loading="lazy" /></a>`. Width/height attrs reserve layout space before the asset loads (no CLS).
   - **PDF / other:** small card — paperclip icon + filename + formatted size + download icon, all inside an `<a target="_blank">`.
2. **`MessageBubble.tsx`** — render the existing body div, then `<AttachmentInBubble message={message} />` below it. Body renders even when empty if there's an attachment (so the bubble has something to anchor) — but if body is empty AND there's an attachment, skip the empty `<div>` for cleaner layout.

## 5. Acceptance Verification
| AC | Proof |
|---|---|
| 1 — 5MB upload → Cloudinary URL embedded in message | `chat-attachments.test.ts → "AC1: 5MB upload → URL → embed in message"`. Manual: open the chat composer, click the paperclip, pick a 5MB JPG → preview chip appears → type something → Send → bubble shows the inline image. Refresh → image is still there (persisted). |
| 2 — >10MB upload → 413 | `chat-attachments.test.ts → "AC2: 11MB → 413 ATTACHMENT_TOO_LARGE"`. Manual: pick an 11MB file → toast "Attachment must be 10 MB or smaller" + chip never appears. |

## 6. Definition of Done
**DB:** six nullable attachment columns added to `messages` table; migration applied to dev + test DBs.
**BE:** `FileStorage.uploadChatAttachment` on Cloudinary + memory implementations · `chatAttachmentUpload` multer preset (10MB cap, image/PDF mime allowlist) · `mapChatAttachmentMulterError` returns **413** for size · `POST /chat/uploads` returns the result shape · `POST /chat/conversations/:id/messages` accepts attachment fields with Zod refine guarding "body or attachment required" · ~5 new tests + existing 406 still green · ESLint + typecheck clean.
**FE:** paperclip button on the composer → file picker → upload → preview chip → send embeds the attachment · smile button → 60-emoji popover → inserts at cursor · `MessageBubble` renders inline image (max 360×360, lazy-loaded, click-to-open) or PDF file card · sonner errors on upload failure · web typecheck clean.
**Ship:** Postman EPIC 12 + `Upload chat attachment` (multipart) entry + updated `Send message` example with attachment fields · PR linked to Jira `12.5` with a note that voice chat is deferred (see §7).

## 7. Notes / Decisions
- **Voice chat is deferred to its own epic.** The story title bundles it, but the description, ACs, and 5 SP estimate cover only attachments. Honest scoping: *audio calls* require WebRTC + signaling + STUN/TURN + permissions UX + connection state machine (~21 SP minimum); *voice messages* require MediaRecorder UX + a player component + the same upload pipeline as files (~5 SP on its own). Pretending either fits inside this story alongside file attachments would deliver something half-built. PR description names this explicitly.
- **Two-step upload (POST /chat/uploads → JSON send) over one-shot multipart-send.** Survives flaky uploads without losing the typed body; keeps the message-send endpoint JSON (axios + WS shape unchanged); enables future drag-paste-image without touching the message routes.
- **413 (not 422) for attachment-too-large.** AC2 names 413 verbatim. The two existing multer presets in the codebase return 422 for size — this one is the spec-mandated exception. Documented in `mapChatAttachmentMulterError`.
- **Single attachment per message; six denormalized columns; no join table.** YAGNI on multi-attachment until we actually want to ship it. The columns are all nullable, the migration is forward-only and additive.
- **Image dimensions captured at upload + stored on the message row.** Lets the FE render `<img width=... height=...>` and reserve layout space before the asset loads — eliminates cumulative layout shift in the thread. Cloudinary returns these dimensions in its upload response for free.
- **`resource_type: image` for images, `raw` for PDFs.** Cloudinary's `image` pipeline does auto-format / auto-quality optimization; `raw` is a passthrough. PDFs as `image` would let us request a first-page thumbnail later but adds latency now and we don't need it for this story.
- **No filename in the URL.** Cloudinary's `public_id` uses our generated UUID, not the user's filename. Avoids URL-encoding issues and prevents leaking weird filenames into logs.
- **Body is allowed to be empty when an attachment is present.** Zod refine guards "at least one of (body, attachment) required". An attachment-only message (image with no caption) is the common WhatsApp/Slack pattern.
- **Emoji picker is hand-rolled CSS + Unicode, not a library.** A 60-emoji curated grid covers the most-used reactions (😀 👍 ❤️ 🎉 🔥 🙌 🚀 + faces, hearts, hands). Saves ~150 KB vs `emoji-mart`. Browser native picker (Win+. / Cmd+Ctrl+Space) keeps working; this is just a friendly always-available alternative.
- **Reactions to messages — out of scope.** `MessageReaction` table + per-reaction WS events + UI affordance is its own story. The emoji picker only inserts text into the composer; it doesn't tag existing messages.
- **No virus scanning.** Cloudinary doesn't scan. ClamAV-or-similar is its own infra story. Acceptable risk for an internal-team chat used by tenant employees who already trust each other; we'd revisit if we ever opened external uploads.
- **No attachment delete cascade.** Messages don't have a delete endpoint yet (chat is append-only). When delete lands, the cleanup story will (a) delete the Cloudinary asset and (b) hard-delete the message row OR set a tombstone — TBD then.
- **PDF preview = native browser tab.** Click → opens the URL with `target="_blank"`; the browser's built-in PDF viewer handles it. A custom inline preview (PDF.js, etc.) is heavyweight and the click-to-open pattern matches Slack/Linear/Discord.
- **Lightbox / image gallery — out.** Clicking an inline image opens the asset in a new tab. A proper lightbox (zoom, prev/next, swipe on mobile) is its own polish story.
- **`uploadId` is a UUID minted server-side, not from the client.** Prevents a client from supplying a colliding id that overwrites another tenant's asset (defense in depth on top of the per-tenant Cloudinary subdir).
- **`MAX_CHAT_ATTACHMENT_BYTES = 10 MB` is the gate; no client-side compression.** If users complain about long uploads on slow connections, a future polish story can add browser-side image resize before upload (canvas drawImage to a smaller dimension). Out for now.
