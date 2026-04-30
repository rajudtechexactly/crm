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

**Jira ID:** `12.7` · **Epic:** Chat System (Phase 3) · **Priority / Points:** `P2 | 13`
**Title:** Calls — Screen Share + Call History + Recording (client-side composite)
**Description:** Three follow-up features layered on Story 12.6's WebRTC mesh:
1. **Screen sharing** during a video call (replace camera with screen, swap back).
2. **Call history** — persist every call in the DB and render an inline timeline entry in the conversation thread (Slack-style).
3. **Recording** — initiator-only, client-side canvas composite + Web Audio mix → MediaRecorder → WebM file, downloaded locally and (if small enough) auto-attached to the conversation.
All three reuse the existing call signaling gateway and add no new infrastructure beyond two DB tables.
**Acceptance Criteria:**
- AC1 — During a video call, a participant clicks the **Share screen** button → browser opens its native picker → on selection, all other participants see the screen share replace that participant's video tile within ~1s; clicking **Stop sharing** swaps the camera back.
- AC2 — Every call (started, joined, left, ended) is persisted with timestamps. The conversation thread shows an inline "system row" per ended call: `📞 Voice call · 3:42 · 2 participants` (DM) / `📹 Video call · 5:08 · Alice, Bob, Carol` (group). Reload the page → the row is still there.
- AC3 — The call initiator clicks **Record** → all participants see a "Recording" badge; on **Stop**, the recorder gets a `.webm` file downloaded automatically; if the file is ≤10MB it's also attached to the conversation as a chat message ("Recording · 1:24 · 4.2 MB"). Maximum recording length is 30 minutes (auto-stops to keep file size sane).
- AC4 — Only the initiator can start/stop recording; non-initiators see the badge but no Record button.

---

## 2. Context Check

### 2.1 Three features, why bundle them.
All three sit on top of the **same `useCall.ts` orchestrator + the same `call:state` broadcast pattern**. Doing them in three separate stories would mean three separate PRs touching the same files. Bundling lets a single migration carry the new tables and a single `call:state` payload extension carries `screenSharing` + `recording`.

### 2.2 What exists going in.
- **Story 12.6 shipped:** mesh WebRTC, Google STUN, in-memory `CallState` registry, 9 `call:*` events, `useCall` Zustand store, `CallView`/`ParticipantTile`/`IncomingCallModal`/`CallButton`, ringtone util.
- **Story 12.5 shipped:** Cloudinary chat-attachment upload pipeline (`POST /chat/uploads`, `MAX_CHAT_ATTACHMENT_BYTES = 10MB`, `application/pdf` allowlist + image types). We extend the allowlist to include `video/webm` for recording uploads.
- **Conversation + Message tables exist.** `Message` has the 6 attachment columns from 12.5; the recording can be attached to a normal Message row (no new "recording column").

### 2.3 Screen share — the small one.
- **API:** `navigator.mediaDevices.getDisplayMedia({ video: true, audio: true })`. Returns a MediaStream with one video track (the screen) and zero or one audio tracks (system audio if the browser/user opts in).
- **Swap mechanism:** for each `RTCPeerConnection`, find the video sender (`pc.getSenders().find(s => s.track?.kind === 'video')`) and call `sender.replaceTrack(screenTrack)`. No renegotiation needed (same track kind). On stop, replace back with the original camera track (held in store). System audio gets added as a parallel audio sender via `pc.addTrack(screenAudioTrack)` — DOES require renegotiation, so we trigger an offer→answer round on each peer pair when system audio is present.
- **Auto-stop hook:** `screenTrack.onended = () => stopScreenShare()`. Browsers fire this when the user clicks the system "Stop sharing" overlay.
- **VIDEO calls only.** AUDIO calls have no video sender; adding one mid-call is renegotiation-heavy and noise. Audio-only calls don't get the screen-share button — disabled with tooltip.
- **One sharer at a time per call.** If user A is sharing and user B clicks Share, B's share goes through but A's keeps going (mesh allows multiple). UI shows the most recent sharer prominently. Trade-off: simpler than locking via the server. The norm in Zoom is one-at-a-time, but enforcing that means a server-side check + a "request to take over" UX. Out for this story.

### 2.4 Call history — the persistence one.
- **DB shape — new `Call` and `CallParticipant` tables:**
  ```prisma
  model Call {
    id              String   @id @default(uuid()) @db.Uuid
    tenantId        String   @map("tenant_id") @db.Uuid
    conversationId  String   @map("conversation_id") @db.Uuid
    mode            String   @db.VarChar(8)        // "AUDIO" | "VIDEO"
    initiatorUserId String   @map("initiator_user_id") @db.Uuid
    startedAt       DateTime @default(now()) @map("started_at") @db.Timestamptz(6)
    endedAt         DateTime? @map("ended_at") @db.Timestamptz(6)
    endedReason     String?  @map("ended_reason") @db.VarChar(40)

    conversation    Conversation @relation(fields: [conversationId], references: [id], onDelete: Cascade)
    participants    CallParticipant[]

    @@index([tenantId, conversationId, startedAt])
    @@map("calls")
  }
  model CallParticipant {
    id        String    @id @default(uuid()) @db.Uuid
    callId    String    @map("call_id") @db.Uuid
    userId    String    @map("user_id") @db.Uuid
    name      String    @db.VarChar(120)
    joinedAt  DateTime  @default(now()) @map("joined_at") @db.Timestamptz(6)
    leftAt    DateTime? @map("left_at") @db.Timestamptz(6)

    call      Call @relation(fields: [callId], references: [id], onDelete: Cascade)

    @@unique([callId, userId])
    @@index([userId])
    @@map("call_participants")
  }
  ```
  - `mode` is a `VarChar(8)` not a Prisma enum to avoid the migration churn of adding an enum (existing convo type enum is plenty). String comparison works fine in queries.
  - `name` is denormalized on `CallParticipant` so the call-row UI can render names without a join to `users` (which gets ugly for soft-deleted accounts).
- **BE — gateway integration.** The gateway today maintains in-memory `CallState`. We add async DB persistence as a side effect of:
  - `createCall` → `INSERT INTO calls + INSERT INTO call_participants(initiator)`
  - `addParticipant` (on `call:accept`) → `INSERT INTO call_participants` (or `UPDATE leftAt = NULL` on rejoin)
  - `removeParticipant` (on `call:leave` / disconnect) → `UPDATE leftAt = now()`
  - `endCall` (on cancel, all-left, server cleanup) → `UPDATE endedAt = now(), endedReason = ...`
  - **All wrapped in `try/catch` so DB failures DON'T break the in-flight call** — the call is the user-facing thing; persistence is for history. Log warn on failure.
- **REST — `GET /chat/conversations/:id/calls`.** Returns calls in the convo, ordered by `startedAt desc`, paginated (default 50). Reuses the existing tenant-scoping middleware. No POST endpoint — calls are created via the gateway.
- **FE — render in the message thread.** Mix calls into the timeline. `MessageThread` already fetches messages via `useChatMessages(conversationId)`. We add a parallel `useChatCalls(conversationId)` and merge by timestamp. Each call renders as a **`CallTimelineRow`** — a compact row with icon + mode + duration + participants + (for ended-by-decline) "Missed" tag.
- **Live updates.** When a call ends, server emits `call:ended` (already does). FE invalidates `['chat', 'calls', conversationId]` so the thread shows the new entry without refresh. The same applies on `call:participant-left`.
- **Out of scope:** "Calls" tab in the sidebar (global call log across all convos). The inline-row UX is enough; a dedicated tab is its own polish story.

### 2.5 Recording — the risky one.
- **Approach: client-side canvas composite, initiator-only.** A hidden `<canvas>` of fixed dimensions (1280×720) is painted via `requestAnimationFrame` with all participant video tiles in a grid. Audio mixing via Web Audio API: `MediaStreamAudioSourceNode` for each peer's MediaStream + the local stream, all routed into a `MediaStreamAudioDestinationNode`. The combined `canvas.captureStream()` (video) + audio destination's stream → final MediaStream → `MediaRecorder({ mimeType: 'video/webm;codecs=vp9,opus' })`. On stop: collected `Blob` with `type: 'video/webm'`.
- **Why initiator-only.** If every participant could record, you'd get N copies of the same call (storage waste) and a permission dance ("Alice is recording — does Bob consent?" each time). Restricting to the initiator avoids the consent UX at MVP cost. Future polish: any participant can request, server approves only after all-consent.
- **Why client-side, not server.** Mesh: the server never sees media. To record server-side we'd need a "recorder peer" (headless Chromium joining as a participant) — multi-week build. Client-side keeps this story under 13 SP.
- **Browser support.** `MediaRecorder` + `canvas.captureStream` work on Chrome/Edge/Firefox/Safari 14.1+ (webm with VP9+Opus on Chromium/Firefox; Safari prefers H.264+AAC in MP4). We'll use `mimeType` with a fallback chain: `video/webm;codecs=vp9,opus` → `video/webm;codecs=vp8,opus` → `video/mp4` → unsupported toast.
- **Length cap = 30 minutes.** Auto-stop at the cap so files don't exceed 1.5–2 GB. Most mesh calls won't hit this.
- **Output flow:**
  1. `MediaRecorder` accumulates chunks every 1s (`timeslice: 1000`).
  2. On stop, concat chunks into a single `Blob`.
  3. **Always download to user's Downloads** via `URL.createObjectURL(blob)` + `<a download>` — guaranteed local copy.
  4. **If `blob.size <= MAX_CHAT_ATTACHMENT_BYTES (10MB)`:** also upload via the existing `POST /chat/uploads` pipeline (we extend `ALLOWED_CHAT_ATTACHMENT_MIME` to include `video/webm` and `video/mp4`) → on success, `POST /chat/conversations/:id/messages` with the attachment fields → recording shows up as a chat message with an inline `<video controls>` player. Body: `"Recording · 1:24"` (mm:ss).
  5. **If too large:** toast "Recording saved to Downloads (too large to attach to chat)".
- **All participants see a `recording: true` indicator.** Done by extending the existing `call:state` payload with a `recording: boolean` field. The recorder broadcasts on start/stop. UI shows a red "REC" badge on the CallView header.
- **Server-side gate.** The gateway only accepts `call:recording-start` / `call:recording-stop` from the initiator. (Client-side `RecordButton` is also gated, but server is the source of truth.)
- **Out of scope:**
  - **Per-participant consent flow** — single-user start/stop only, no opt-in modal for non-initiators.
  - **Recording resumed across reconnects** — if the recorder's tab refreshes, the recording is lost (the WebM in-progress file is gone). Acceptable.
  - **Audio-only call recording** — same approach but skips canvas, just MediaRecorder of the audio destination stream. Plumbed but not the focus.
  - **Server-side recording / SFU recorder** — requires Puppeteer or a real SFU. Future story.
  - **Transcription** — out.
  - **Recording playback inside CallView** — the recording is delivered as a chat-message `<video>` after the call. Users replay via the message thread.

### 2.6 Risks called out in advance.
- **Screen share + system audio renegotiation** is the trickiest WebRTC bit. If the renegotiation race-conditions (both sides re-offering at once), peers may stick at "have-local-offer". Test on 3-peer group calls.
- **Recording with N>2 peers** stresses the canvas paint loop on slower machines. We'll pin canvas dimensions to 1280×720 and tile counts up to 4; tile size shrinks as N grows.
- **Cloudinary `raw` vs `video` resource type** for webm. Cloudinary treats `.webm` as `video` resource_type for transformation/playback. Storage is the same. Verify with a small test upload before shipping.
- **DB persistence races with rapid disconnects** (e.g., a participant closes their tab during the gateway disconnect handler's await). Use `try/catch` + log warn; don't propagate.

## 3. Files to Touch
| Layer | Path |
|---|---|
| DB | `packages/db/prisma/schema.prisma` (+ `Call` + `CallParticipant` models, + `calls Call[]` relation on `Conversation`) · `packages/db/prisma/migrations/<ts>_call_history/migration.sql` |
| API (modify) | `apps/api/src/shared/chat/calls.ts` (no behavior change — exposed types only used elsewhere) · `apps/api/src/shared/chat/gateway.ts` (persist on createCall/addParticipant/removeParticipant/endCall; new `call:recording-start` + `call:recording-stop` handlers; relay `screenSharing` + `recording` flags through `call:state`) · `apps/api/src/shared/chat/calls-history.ts` (NEW — DB persistence helpers, isolated from gateway) · `apps/api/src/modules/chat/calls-history.service.ts` + `controller.ts` + `routes.ts` (NEW — `GET /chat/conversations/:id/calls`) · `apps/api/src/modules/chat/routes.ts` (mount the new sub-router) · `apps/api/src/shared/upload.ts` (extend `ALLOWED_CHAT_ATTACHMENT_MIME` with `video/webm` + `video/mp4`) · `apps/api/src/shared/storage/FileStorage.ts` (`resource_type: video` for `video/*` mime types) |
| Shared types | `packages/shared-types/src/chat.ts` (extend `CallStatePayload` with `screenSharing?: boolean` + `recording?: boolean`; add `CALL_EVENTS.RECORDING_START` / `.RECORDING_STOP`; add `CallHistoryEntry` + `CallHistoryParticipant` types) |
| API tests | `apps/api/src/shared/chat/gateway-calls.test.ts` (extend with: recording start/stop only-initiator gate; DB rows after createCall/leave/end) · `apps/api/src/modules/chat/calls-history.test.ts` (NEW — 4 cases: list returns calls in convo, paginated, ordered desc; ended_at populated; participant leftAt updated; cross-tenant isolation) |
| FE (modify) | `apps/web/src/features/chat/socket/useCall.ts` (add `screenStream` + `isRecording` state; `startScreenShare`, `stopScreenShare`, `startRecording`, `stopRecording` actions; `screenSharing`/`recording` propagated through `call:state`) · `apps/web/src/features/chat/components/CallView.tsx` (Share + Record buttons in controls bar; "REC" badge in header) · `apps/web/src/features/chat/components/ParticipantTile.tsx` (badge when peer is sharing screen) · `apps/web/src/features/chat/components/MessageThread.tsx` (merge call rows into timeline) |
| FE (new) | `apps/web/src/features/chat/components/CallTimelineRow.tsx` (system-message-style row: icon + mode + duration + participants) · `apps/web/src/features/chat/api/useChatCalls.ts` (`useQuery(['chat','calls', conversationId])`) · `apps/web/src/features/chat/utils/recorder.ts` (canvas composite + WebAudio mix + MediaRecorder; pure utilities — no React) |
| Postman | EPIC 12 — new `GET Calls in conversation` entry; doc on the new `call:recording-start` / `call:recording-stop` WS events |
| Docs | `user_manual.html` — extend "Voice & video calls" section with: starting screen share, viewing call history in the thread, recording (initiator-only, 30-min cap, auto-attach if ≤10MB) |

## 4. Implementation Steps

### 4.1 DB
1. Add `Call` + `CallParticipant` models per §2.4.
2. Generate migration `<ts>_call_history` — two `CREATE TABLE`s with indexes; add the back-relation on `Conversation` (`calls Call[]`).
3. Run `prisma generate` + apply locally.

### 4.2 BE — call-history persistence (`shared/chat/calls-history.ts`)
1. Export async helpers — each wrapped in `try/catch` returning a result discriminator:
   ```ts
   export async function persistCallStarted(state: CallState): Promise<void> {...}
   export async function persistParticipantJoined(callId, p): Promise<void> {...}
   export async function persistParticipantLeft(callId, userId): Promise<void> {...}
   export async function persistCallEnded(callId, reason?): Promise<void> {...}
   ```
2. Each uses `rawPrisma()` (not tenant-scoped — tenancy is enforced upstream by the gateway's auth + membership check).

### 4.3 BE — gateway hooks (`shared/chat/gateway.ts`)
1. After `createCall(...)` returns the new state → `void persistCallStarted(state).catch(err => logger.warn({err}, 'calls: persist start failed'))`.
2. After `addParticipant(...)` ok → `void persistParticipantJoined(...)`.
3. After `removeParticipant(...)` (in both `call:leave` handler and `disconnect` handler) → `void persistParticipantLeft(...)`. If `result.ended` → also `void persistCallEnded(callId)`.
4. After `endCall(...)` (in `call:cancel`, DIRECT-reject path) → `void persistCallEnded(callId, reason)`.
5. New `socket.on("call:recording-start", ...)`:
   - Zod parse `{ callId }`
   - Verify caller is `state.initiatorUserId`. Reject silently otherwise (warn log).
   - Broadcast `call:state { recording: true, fromUserId: caller }` to all participants.
6. New `socket.on("call:recording-stop", ...)`:
   - Same gate; broadcast `call:state { recording: false }`.
7. Extend `callStateSchema` to include optional `screenSharing` + `recording` booleans.

### 4.4 BE — REST (`modules/chat/calls-history`)
1. **Service:**
   ```ts
   export async function listCallsInConversation(ctx: Ctx, conversationId: string, page = 1, limit = 50) {
     // Verify membership (re-use existing helper).
     await loadConversationOrThrow(ctx, conversationId);
     const rows = await prisma().call.findMany({
       where: { tenantId: ctx.tenantId, conversationId },
       include: { participants: { select: { userId: true, name: true, joinedAt: true, leftAt: true } } },
       orderBy: { startedAt: 'desc' },
       skip: (page - 1) * limit,
       take: limit,
     });
     return rows.map(toCallHistoryDto);
   }
   ```
2. **Controller + routes:** `GET /chat/conversations/:id/calls?page=&limit=`. Standard envelope `{ rows, meta }`.

### 4.5 BE — upload mime extension
1. `ALLOWED_CHAT_ATTACHMENT_MIME` += `'video/webm', 'video/mp4'`.
2. `CloudinaryStorage.uploadChatAttachment` → if `mimeType.startsWith('video/')` use `resource_type: 'video'`. Returns `width`/`height` from Cloudinary's video metadata when available (else null).

### 4.6 BE — tests
1. Extend `gateway-calls.test.ts`:
   - Recording start by non-initiator → no broadcast.
   - Recording start by initiator → all participants receive `call:state { recording: true }`.
2. New `calls-history.test.ts`:
   - Start a call via `call:invite` + `call:accept` → `GET /chat/conversations/:id/calls` returns one row with `endedAt: null`, both participants present.
   - End the call via `call:cancel` → `endedAt` populated.
   - User from a different tenant → 404 (membership enforced).
   - Pagination: 60 calls, page 1 returns 50, page 2 returns 10.

### 4.7 FE — useCall extensions (`socket/useCall.ts`)
1. Add to store: `screenStream: MediaStream | null`, `originalCameraTrack: MediaStreamTrack | null`, `isRecording: boolean`, `recordingPeerNames: { userId: string; name: string }[]` (track who else is recording).
2. **`startScreenShare()`:**
   - `navigator.mediaDevices.getDisplayMedia({ video: true, audio: true })`.
   - For each peer's PC: find the video sender, capture the current track as `originalCameraTrack` (only on the first peer; same track is shared across senders since one local stream).
   - `sender.replaceTrack(screenVideoTrack)` for each peer.
   - If screen has an audio track: `pc.addTrack(screenAudioTrack)` per peer + `await renegotiate(pc)` (createOffer → setLocalDescription → emit `call:offer`).
   - Set `screenStream`; emit `call:state { ..., screenSharing: true }`.
   - Listen `screenVideoTrack.onended = () => stopScreenShare()`.
3. **`stopScreenShare()`:** reverse — replace each peer's video sender's track with `originalCameraTrack`; remove the screen audio sender if added; stop the screenStream tracks; set `screenStream: null`; emit `call:state { ..., screenSharing: false }`.
4. **`startRecording()`** (calls `recorder.ts`'s `RecordingSession.start()` — see 4.9). Emits `call:recording-start`. Sets `isRecording: true`.
5. **`stopRecording()`** — calls session's `.stop()` → returns Blob; emits `call:recording-stop`; downloads + optionally uploads.
6. Update `_onRemoteState` handler to reflect `screenSharing` / `recording` flags on the per-peer entry.

### 4.8 FE — recorder util (`utils/recorder.ts`)
```ts
export interface RecordingSession {
  start(): void;
  stop(): Promise<Blob>;
  isRecording: () => boolean;
}
export function createRecordingSession(opts: {
  width: number; height: number;
  getPeers: () => { userId: string; remoteStream: MediaStream; name: string }[];
  localStream: MediaStream;
  maxDurationMs: number;
}): RecordingSession;
```
- Internally creates an offscreen `<canvas>` + RAF loop painting peers in a tiled grid (1×1, 2×1, 2×2 based on count) + `<video>` elements wired to each remote MediaStream as paint sources.
- WebAudio: `AudioContext` → mix all peer streams + local mic into a `MediaStreamAudioDestinationNode`. Local track must NOT be played back to speakers (echo) — we use a dedicated AudioContext that doesn't connect to `destination`, only to the recording output.
- `MediaRecorder` chained with `mimeType` fallback. Emits `dataavailable` chunks every 1s.
- `stop()` resolves with concat'd Blob.
- Auto-stop at `maxDurationMs`.

### 4.9 FE — UI
1. **`CallView.tsx`:** add two new buttons in the controls bar — Share (Monitor icon) + Record (Circle icon, red when active). Show "REC" badge in the header when `isRecording`. Show "Screen sharing" pill when any peer is sharing.
2. **`ParticipantTile.tsx`:** if peer's `screenSharing` is true, replace tile content with a `<video>` of the peer's stream (their video sender now carries the screen) + a corner pill "Sharing screen".
3. **`CallTimelineRow.tsx`:** centered horizontal row with icon (`Phone` for AUDIO, `Video` for VIDEO), title (`Voice call` / `Video call`), duration (`mm:ss`), participants (`Alice, Bob, Carol`), tone color: brand for completed, slate for missed.
4. **`MessageThread.tsx`:** merge `messages` and `calls` arrays by timestamp → render `<MessageBubble>` or `<CallTimelineRow>` per row.

### 4.10 FE — `useChatCalls.ts`
Standard `useQuery(['chat','calls', conversationId])` → `GET /chat/conversations/:id/calls` → returns `CallHistoryEntry[]`. Invalidate on `call:ended` socket event (subscribed via the existing `useChatSocket.on()` plumbing).

### 4.11 Docs
Extend the existing `#chat-calls` section in `user_manual.html` with three sub-sections:
- **Sharing your screen** — click the monitor icon during a video call → pick window/screen → others see it; click again to stop.
- **Call history** — every call leaves a row in the conversation timeline showing duration + participants.
- **Recording** — initiator clicks Record (red dot); all participants see "REC" badge; click again to stop; file downloads to your computer; if it's small enough (≤10MB / about 90 seconds at default quality) it's also auto-attached to the conversation as a video message.

## 5. Acceptance Verification
| AC | Proof |
|---|---|
| 1 — Screen share replaces video tile within ~1s | Manual: 2-browser DM, A clicks Share, picks a window → B's tile of A becomes the shared window within ~1s. A clicks Stop → B's tile reverts to A's camera. |
| 2 — Calls persisted + rendered inline | `calls-history.test.ts → "Start + end → row exists with endedAt"`. Manual: make a call, end it; reload the page; the call row is in the thread. |
| 3 — Recording flow end-to-end | Manual: 2-browser DM in video; initiator clicks Record (REC badge appears for both); chat for 30s; click Stop; webm downloads + small enough → also appears as a chat message with an inline player. |
| 4 — Only initiator can record | `gateway-calls.test.ts → "non-initiator call:recording-start → silently dropped"`. Manual: B (non-initiator) has no Record button. |

## 6. Definition of Done
**DB:** `Call` + `CallParticipant` tables migrated; foreign keys cascade on Conversation delete.
**BE:** persistence helpers wired into the existing call gateway (start/join/leave/end) with try/catch + warn-on-failure · `GET /chat/conversations/:id/calls` returns paginated history · `call:recording-start` / `call:recording-stop` gated to initiator · `call:state` carries `screenSharing` + `recording` · upload allowlist extended to `video/webm` + `video/mp4` · ESLint + typecheck clean · ~6 new tests + existing 23+40 still green.
**FE:** Share button starts screen share, swaps back cleanly, surfaces remote sharer in tile · Record button (initiator-only) records via canvas+WebAudio composite, downloads, auto-attaches if small · `MessageThread` merges call rows inline · `useChatCalls` invalidates on `call:ended` · web typecheck clean.
**Ship:** `user_manual.html` updated · Postman EPIC 12 adds `GET Calls` entry + doc note · PR linked to Jira `12.7` with scope-and-risk callouts named in §7.

## 7. Notes / Decisions
- **Three features, one story.** They share the call gateway and `call:state` channel; bundling avoids three concurrent PRs editing the same files. Trade-off: bigger PR, slower review. Acceptable because the surface is one feature area (chat/calls).
- **No new infra. No SFU. No TURN. No LiveKit.** All three features stay on the existing mesh + Socket.IO + Cloudinary stack.
- **Screen share — VIDEO calls only.** Audio-only doesn't have a video sender to replace; adding one mid-call is renegotiation cost we don't need at MVP.
- **Screen share — multiple sharers allowed.** Mesh permits it; the UI just shows the most recently received share. Single-sharer enforcement is a server-side lock we can add later.
- **Call history — denormalized `name` on CallParticipant.** Soft-deleted users still render correctly in the timeline. Trade-off: name-rename doesn't update old call rows. Acceptable.
- **Call history — inline rows over a sidebar tab.** Less surface area; the conversation IS the natural call log. Sidebar tab is a future polish.
- **Persistence runs as fire-and-forget side effects.** A DB blip cannot break a live call. Worst case: missing rows in history (logged warn).
- **Recording — initiator-only.** Cuts the consent UX entirely. Future: per-participant opt-in modal.
- **Recording — client-side composite.** Server-side recording would need a recorder peer (headless Chromium joining the call). Multi-week build, deferred.
- **Recording — webm with VP9+Opus default.** Cross-browser playback is good (Chromium, Firefox; Safari 14.1+ supports webm import via system codec or via `video/mp4` fallback).
- **Recording — 30-min cap.** Files past that are >1.5GB and a chat-thread upload is meaningless. Auto-stop at the cap. Initiator can immediately start a new recording if they want.
- **Recording — always download locally; chat-attach only if ≤10MB.** Guarantees the recorder always has the file even if the upload step fails. The 10MB attach gate is the existing `MAX_CHAT_ATTACHMENT_BYTES` — bumping that for video uploads is its own discussion (storage cost, retention).
- **`video/webm` Cloudinary handling.** Cloudinary's `video` resource_type covers webm; the existing `image`/`raw`/`audio` switch in `FileStorage.uploadChatAttachment` extends to `video` cleanly.
- **No transcription.** Speech-to-text is a paid API (Whisper, Deepgram, AssemblyAI) and a separate product decision.
- **No screen-sharing audio renegotiation when system audio is unavailable.** The most common path (window share, no system audio) skips renegotiation entirely. We only renegotiate when `getDisplayMedia` returns an audio track AND the user OK'd "share audio" in the picker.
- **Recording during screen share works.** The canvas paints whatever the peer's video sender is currently transmitting — if it's the screen, the recording captures the screen. No special case.
- **TURN audit cron is scheduled separately** (out of this story). 4 weeks from 2026-04-30 → 2026-05-28.
