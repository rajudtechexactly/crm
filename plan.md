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

**Jira ID:** `12.6` · **Epic:** Chat System (Phase 3) · **Priority / Points:** `P2 | 8`
**Title:** Video Calls — 1:1 + Group Mesh (≤4 participants, fully free, no SFU)
**Description:** Add audio + video calling on top of existing chat conversations. DIRECT conversations get classic 1:1 P2P calls; GROUP conversations get full-mesh group calls capped at 4 concurrent participants (mesh's practical limit on typical home upload links). Pure WebRTC — signaling rides on the existing Socket.IO gateway, ICE uses Google's free public STUN servers, **no TURN, no SFU, no recording, no screen share, no LiveKit**. Zero infrastructure cost, zero new accounts, zero new env vars.
**Acceptance Criteria:**
- AC1 — Given a DIRECT conversation, When user A clicks the call button, Then user B receives a full-screen incoming-call modal with ringtone + Accept/Decline; on Accept, both users see each other's video and hear each other's audio within ~3s on a normal home network.
- AC2 — Given a GROUP conversation with ≤4 members, When members join the call, Then each sees one tile per remote participant + their own local Picture-in-Picture; a 5th invitee is rejected by the server with `CALL_FULL` (HTTP-equivalent over WS).
- AC3 — Given any participant clicks Hangup or closes the tab, Then within 5s the other participants see them removed from the grid.
- AC4 — Given a participant toggles mic-mute or camera-off, Then within 1s the other participants see the change reflected on that participant's tile (greyed video / mic-off icon).

---

## 2. Context Check
- **Why mesh, not SFU.** With ≤4 participants every browser uploads ≤3 streams = manageable on a 5–10 Mbps upload link. The moment we want 5+ participants we'd need an SFU (LiveKit / mediasoup / Jitsi videobridge); the user has explicitly chosen to defer that until customer demand justifies running one. Mesh keeps the build entirely client-side: server is a dumb signaling relay, never sees media bytes. **Server enforces the cap of 4 on the `call:invite`/`call:join` paths.**
- **Why no TURN.** TURN matters only when both peers are behind symmetric NATs / strict corporate firewalls. ~10–15% of real-world calls need it. We accept that those calls fail in this MVP — error toast says "Could not connect — try a different network." If usage data shows it's actually a problem, two follow-up paths: (a) install **coturn** on the existing API VPS (10 min config, $0), or (b) point at **Open Relay Project** (`openrelay.metered.ca` — free public TURN, no signup). Neither is in this story.
- **Signaling rides on existing Socket.IO.** The chat gateway is already authenticated, tenant-scoped, and joins each socket to a per-user room. Reusing it for SDP/ICE relay means: no new auth surface, no new transport, no new env vars. We add a small set of `call:*` events on the same gateway. The relay logic checks: (1) sender is a member of the conversation the call belongs to, (2) target user is a current participant of the call. Anything else → silent drop + warn log.
- **No DB changes — calls are ephemeral.** Adding a `Call` table buys nothing today (no UI consumes it; the chat thread is enough of a record). State lives in an **in-memory `Map<callId, CallState>`** on the API process, with TTL cleanup on socket-disconnect. If the API restarts, all in-flight calls die — acceptable for an MVP. Call history / missed-call notifications would be a future story (`Call` + `CallParticipant` tables + push notifications + a "Calls" tab). Out for this one.
- **Server-side `CallState` shape:**
  ```ts
  type CallState = {
    callId: string;          // uuid v4 minted by server on `call:invite`
    tenantId: string;        // for cross-tenant isolation guard
    conversationId: string;
    mode: 'AUDIO' | 'VIDEO';
    initiatorUserId: string;
    participants: Map<string, { socketId: string; joinedAt: number; }>;
    invitedAt: number;
  };
  ```
  Lookups are by `callId`. A garbage-collect tick every 30s drops calls older than 30 min (sanity floor).
- **Event matrix (Socket.IO).** All events carry `callId`. Server validates membership + tenant on every relay.
  | Event | Direction | Server action |
  |---|---|---|
  | `call:invite` `{ conversationId, mode }` | client → server | mint `callId`, register `CallState` with initiator only, broadcast `call:incoming` to **other** convo members' user-rooms; if `participants.length >= 4` (group already in call) → reply `call:rejected { reason: 'CALL_FULL' }` to initiator |
  | `call:incoming` `{ callId, conversationId, mode, fromUserId, fromName }` | server → invitee | client opens IncomingCallModal |
  | `call:accept` `{ callId }` | invitee → server | add invitee to participants; emit `call:participants` to everyone in the call (the new joiner triggers each existing participant to send them an offer) |
  | `call:reject` `{ callId, reason? }` | invitee → server | drop invitee; if no participants left other than initiator, emit `call:ended` to initiator |
  | `call:cancel` `{ callId }` | initiator → server | end the call before answer; emit `call:ended` to all invitees |
  | `call:join` `{ callId }` | client → server | for "join in-progress group call" UX (later); enforce ≤4 cap |
  | `call:leave` `{ callId }` | client → server | remove from participants; emit `call:participant-left` to others; if 0 participants left, drop the CallState |
  | `call:participants` `{ callId, userIds[] }` | server → all participants | full roster snapshot whenever it changes |
  | `call:offer` `{ callId, toUserId, sdp }` | client → server → target | relay verbatim only if both sender and target are participants of `callId` |
  | `call:answer` `{ callId, toUserId, sdp }` | same | same |
  | `call:ice` `{ callId, toUserId, candidate }` | same | same |
  | `call:state` `{ callId, audio, video }` | client → server → all peers | broadcast mute / camera-off state for UI |
  | `call:ended` `{ callId, reason? }` | server → all participants | terminal — clients tear down PCs and close UI |
  - **Disconnect cleanup**: when a socket disconnects, the gateway iterates `CallState`s the user is in and emits `call:participant-left` for each; if the call empties, it's dropped.
- **Mesh peer-pair offer/answer protocol.**
  - When a new participant joins (server emits updated `call:participants` roster), each **existing** participant initiates `call:offer` toward the new joiner. The joiner responds with `call:answer`. ICE candidates trickle in both directions via `call:ice`. **Server is a pure relay — never inspects SDP.**
  - Avoids the "glare" problem (both sides offering simultaneously) by making the rule deterministic: existing participants offer, new joiners answer. Server's roster ordering is the source of truth.
- **Free STUN.** ICE config:
  ```ts
  const RTC_CONFIG: RTCConfiguration = {
    iceServers: [
      { urls: 'stun:stun.l.google.com:19302' },
      { urls: 'stun:stun1.l.google.com:19302' },
    ],
  };
  ```
  Hardcoded constant on the FE. No env var, no key, no rate limit (Google's been running these since 2010). Future TURN can be added by extending this array.
- **Permissions UX.** First call attempt fires `getUserMedia({ audio: true, video: mode === 'VIDEO' })`. Browsers gate on a permission prompt. Failures we handle:
  - `NotAllowedError` (user clicked Deny) → toast "Camera/mic access denied. Update site permissions and try again." + close call view.
  - `NotFoundError` (no device) → toast "No camera or microphone found."
  - `NotReadableError` (device in use by another app) → toast "Camera or mic is in use by another app."
  - Generic → toast with the error message.
- **Ringtone.** Reuse the existing `playMessageChime()` infra — duplicate-and-tweak into `playRingtone()` that loops a 1.5s two-tone WAV until accept/decline/timeout (45s). Same base64 data-URI approach, no new asset. Also the existing user-gesture unlock in `sound.ts` covers this (page is already unlocked by the time someone clicks the call button).
- **Group-cap enforcement on the FE too (defense in depth).** The `CallButton` reads `conversation.members.length`; for GROUP convos with >4 members the button is disabled with tooltip "Group calls are limited to 4 participants in this build". Server still enforces — FE check is a UX nicety.
- **Z-index / layout strategy for the call UI.**
  - `IncomingCallModal` — fixed `inset-0`, `z-50`, dark backdrop, centered card. Renders at the app shell level (mounted from `RequireAuth`, fed by a tiny `useIncomingCallStore` — Zustand singleton like `useChatSocket`). Means an incoming call is visible from *any* page, not just `/messages/*`.
  - `CallView` — fixed `inset-0`, `z-40`, full-screen black background. Participant grid auto-lays-out 1×1 (1 remote), 2×1 (2 remotes), 2×2 (3 remotes). Local stream is a 200×150 PiP in the bottom-right. Controls bar at the bottom: mic toggle, cam toggle, hangup (red).
  - The chat header gets a small `CallButton` (camera-icon, brand color). Clicking opens the call modal directly (no confirm), starts the local stream, and emits `call:invite`.
- **Mute / camera-off semantics.** Toggling mic mutes the local `MediaStreamTrack` (`track.enabled = false`) on every existing PC's sender — no renegotiation needed. Camera off uses `replaceTrack(null)` on the video sender (so remote sees a frozen black frame instead of the last frame). Local UI shows the icons toggled. We also emit `call:state` so remotes can render the mute icon on the participant tile (a cleaner UX than relying on "is the audio level zero").
- **Audio-only calls** (`mode: 'AUDIO'`). Same protocol; `getUserMedia({ video: false })`. UI shows avatars instead of video tiles. Saves bandwidth and is the polite default for desks-with-no-camera. Composer gets two buttons: phone icon + camera icon, side by side.
- **Out of scope (must be explicit — story is already 8 SP):**
  - **TURN server** (coturn or Open Relay) — accept the 10–15% strict-NAT failure rate; document in §7.
  - **SFU / LiveKit / mediasoup** — only needed for 5+ participants, deferred until product demand.
  - **Call history persistence** — no `Call` / `CallParticipant` tables. Future story.
  - **Missed-call notifications** — when invitee is offline, the call simply rings and times out at 45s. No "you missed a call from X" entry in the chat thread (yet).
  - **Browser push notifications** for calls when tab is backgrounded — title-flash + favicon-bump only.
  - **Recording** — would need server-side stream capture (which means an SFU or a recording bot peer). Multi-week build.
  - **Screen sharing** — `getDisplayMedia` works in browsers but adds a whole UI surface (which screen, system audio toggle, share-only-window vs full-screen). Future story.
  - **Background blur / virtual backgrounds** — needs MediaPipe / TensorFlow.js, large bundle. Future polish.
  - **Speaker view vs gallery toggle** — gallery only.
  - **Reactions during call (emoji react)** — future polish.
  - **Mobile responsive optimization** — works on mobile browsers (WebRTC is universal) but the controls bar is desktop-first; no specific mobile pass.
  - **Renegotiation for adding mid-call screen share** — out (no screen share).
  - **Call quality stats overlay** — future debug story.
  - **Bandwidth-adaptive simulcast** — only an SFU can do that. Not applicable to mesh.
  - **End-to-end encryption beyond browser default DTLS-SRTP** — DTLS-SRTP is already E2E between peers in mesh; no extra layer needed (and an SFU would be the only reason to add insertable streams).
  - **Per-tenant call billing / usage logs.** No DB rows = no usage logs. When we do add the Call table, billing telemetry comes free.

## 3. Files to Touch
| Layer | Path |
|---|---|
| DB | **none** (calls are ephemeral; no schema change) |
| API (new) | `apps/api/src/shared/chat/calls.ts` (in-memory `CallState` registry + helper functions: `createCall`, `addParticipant`, `removeParticipant`, `endCall`, `getCall`, `getCallsByUser`) |
| API (modify) | `apps/api/src/shared/chat/gateway.ts` (register `call:*` event handlers; on socket-disconnect iterate calls and clean up) · `apps/api/src/shared/chat/types.ts` *(if exists)* — types for the new event payloads, or inline in the gateway |
| Shared types | `packages/shared-types/src/chat.ts` (export `CallEventName` union, `CallInvitePayload`, `CallIncomingPayload`, `CallParticipantsPayload`, `CallOfferPayload`, `CallAnswerPayload`, `CallIcePayload`, `CallStatePayload`, `CallEndedPayload`; `CALL_EVENTS` const; `CallMode = 'AUDIO' \| 'VIDEO'`) |
| API tests | `apps/api/src/shared/chat/gateway-calls.test.ts` (~10 cases — see §4) |
| FE (new) | `apps/web/src/features/chat/socket/useCall.ts` (the heart of the FE — manages local state, RTCPeerConnections per peer, signaling, mute/cam toggles) · `apps/web/src/features/chat/socket/useIncomingCallStore.ts` (Zustand singleton — receives `call:incoming` and stores the pending invite so the modal can render from any page) · `apps/web/src/features/chat/components/IncomingCallModal.tsx` · `apps/web/src/features/chat/components/CallView.tsx` (full-screen overlay + participant grid + controls) · `apps/web/src/features/chat/components/ParticipantTile.tsx` (one tile — `<video ref autoPlay playsInline>` + name + mute icon overlay) · `apps/web/src/features/chat/components/CallButton.tsx` (camera + phone icon-buttons in chat header) · `apps/web/src/features/chat/utils/ringtone.ts` (loops a base64 WAV on a single Audio element) · `apps/web/src/features/chat/utils/rtc.ts` (`RTC_CONFIG` constant + small helpers like `applyMuteState`, `attachLocalStream`) |
| FE (modify) | `apps/web/src/features/chat/pages/MessagesPage.tsx` (add `<CallButton>` in the header next to the bell) · `apps/web/src/app/RequireAuth.tsx` (mount `<IncomingCallModal>` + `<CallView>` so they're visible app-wide; subscribe `useIncomingCallStore` to socket) · `apps/web/src/features/chat/socket/useChatSocket.ts` (no behavior change — the new `call:*` events use the existing `on()` / `emit()` API) |
| FE tests | none new — WebRTC interaction is too browser-API-heavy for vitest+jsdom; verified via manual checks per §5 |
| Postman | EPIC 12 — no REST endpoints added; `WS Events` doc note in the collection root describing the `call:*` events and their payloads |
| Docs | `user_manual.html` — add a "Voice & Video Calls" sub-entry under "Communication (chat)" with how to start/answer/leave a call + the 4-participant cap |

## 4. Implementation Steps

**BE — call registry (`shared/chat/calls.ts`):**
1. Module-level `Map<string, CallState>` keyed by `callId`. Plus a reverse index `Map<string, Set<string>>` (userId → set of callIds) so disconnect cleanup is O(1) per user.
2. **`createCall(opts)`** — validates `tenantId` + `conversationId` + `initiatorUserId`; mints `callId = randomUUID()`; registers the state with the initiator as the only participant; returns `CallState`.
3. **`addParticipant(callId, userId, socketId)`** — refuses if already 4 participants (returns `{ ok: false, reason: 'CALL_FULL' }`); otherwise adds, returns the updated roster.
4. **`removeParticipant(callId, userId)`** — removes; if 0 participants left, drops the state and returns `{ ended: true }`.
5. **`endCall(callId)`** — drops the state and returns the participant list at-end (so the gateway can emit `call:ended` to everyone).
6. **30-second GC tick** — `setInterval` removes calls older than 30 minutes (paranoia floor against leaks).

**BE — gateway wiring (`shared/chat/gateway.ts`):**
1. **`socket.on('call:invite', ...)`** — Zod-parse payload; verify the user is a member of `conversationId`; if conv is GROUP and `members.length > 4` → reply `call:rejected { reason: 'GROUP_TOO_LARGE' }`; else `createCall`, then emit `call:incoming` to every other member's user-room.
2. **`socket.on('call:accept', ...)`** — `addParticipant`; if `CALL_FULL` reply with `call:rejected`; else emit `call:participants` (full roster) to everyone in the call. Each existing participant's client uses this signal to start the offer→answer flow toward the new joiner.
3. **`socket.on('call:reject', ...)`** — `removeParticipant` (well, the invitee was never in `participants` until they accepted — but the call may need to end if no one accepts and the initiator hangs up); emit `call:ended` to all addressed.
4. **`socket.on('call:cancel', ...)`** — initiator-only; `endCall` + emit `call:ended` to all invitees.
5. **`socket.on('call:leave', ...)`** — `removeParticipant`; emit `call:participants` to remaining; if empty, drop.
6. **`socket.on('call:offer'/'call:answer'/'call:ice', ...)`** — relay to `toUserId`'s socket(s) **only if** both sender + target are in the call's participants. Otherwise silent-drop + warn-log.
7. **`socket.on('call:state', ...)`** — broadcast to everyone else in the call.
8. **On `disconnect`** — for each `callId` in the user's reverse-index set, `removeParticipant`; emit `call:participant-left` to others; if call ends, emit `call:ended`.

**Tests (`gateway-calls.test.ts`, ~10 cases):**
1. `call:invite` for DIRECT → other member receives `call:incoming` with same `callId`.
2. `call:invite` for GROUP with 5+ members → initiator receives `call:rejected { reason: 'GROUP_TOO_LARGE' }`.
3. `call:accept` adds the invitee to participants and broadcasts updated `call:participants` to everyone in the call.
4. 5th `call:accept` on a 4-participant group call → `call:rejected { reason: 'CALL_FULL' }`.
5. `call:offer` from a non-participant → silent drop; target receives nothing.
6. `call:offer` from a participant to a non-participant target → silent drop.
7. `call:offer` from one participant to another → target receives the relayed `call:offer` verbatim.
8. `call:cancel` by initiator → all invitees receive `call:ended`.
9. `call:leave` by last participant → call state is dropped; subsequent `call:offer` referencing that `callId` is silent-dropped.
10. Socket-disconnect of a participant → others receive `call:participant-left`; if it was the last, the call ends.

**FE — RTC config + helpers (`utils/rtc.ts`):**
1. Export `RTC_CONFIG` with the two Google STUN URLs.
2. `applyMuteState(pc, audio, video)` — flips `track.enabled` on the local audio track + uses `replaceTrack(null)` for video off.
3. `attachLocalStream(pc, stream)` — adds all tracks to the peer connection.

**FE — `useCall.ts` (Zustand singleton):**
1. State shape:
   ```ts
   type CallStore = {
     state: 'idle' | 'inviting' | 'in-call' | 'ended';
     callId: string | null;
     conversationId: string | null;
     mode: 'AUDIO' | 'VIDEO';
     localStream: MediaStream | null;
     localAudio: boolean;       // mic on?
     localVideo: boolean;       // cam on?
     peers: Map<userId, { pc: RTCPeerConnection; remoteStream: MediaStream; audio: boolean; video: boolean; name: string; }>;
     // actions
     start(conversationId, mode): Promise<void>;
     accept(callId, conversationId, mode, fromUserId): Promise<void>;
     hangup(): void;
     toggleAudio(): void;
     toggleVideo(): void;
     // internal
     _onParticipants(userIds: string[]): void;
     _onOffer(fromUserId, sdp): Promise<void>;
     _onAnswer(fromUserId, sdp): Promise<void>;
     _onIce(fromUserId, candidate): Promise<void>;
     _onParticipantLeft(userId: string): void;
     _onCallEnded(): void;
   }
   ```
2. `start()` — `getUserMedia` → emit `call:invite` → state = `inviting` → wait for `call:participants` (i.e., someone accepted).
3. `accept()` — `getUserMedia` → emit `call:accept` → state = `in-call`. The server's `call:participants` broadcast triggers the existing participants to send offers; we wait for them.
4. **Offer/answer flow** — on `call:participants`, for each new userId we don't have a PC for: if `userId < me.id` lexicographically, **wait** for them to offer; else **we** offer first. Actually simpler rule (deterministic, avoids glare): **existing participants offer to new joiners**. The new joiner waits and answers.
   - `existingParticipantOffersTo(userId)` — `new RTCPeerConnection(RTC_CONFIG)` → attach local tracks → `pc.createOffer()` → `setLocalDescription` → emit `call:offer { toUserId, sdp }`.
   - `_onOffer({ fromUserId, sdp })` — create PC if absent → `setRemoteDescription` → `createAnswer` → `setLocalDescription` → emit `call:answer { toUserId: fromUserId, sdp }`.
5. **ICE trickle** — `pc.onicecandidate` emits `call:ice`. `_onIce` calls `pc.addIceCandidate`.
6. **Remote stream rendering** — `pc.ontrack` event sets `peers.get(userId).remoteStream = ev.streams[0]`; `<ParticipantTile>` binds the `<video>` element's `srcObject` via a ref effect.
7. `hangup()` — emit `call:leave` → close all PCs → stop local tracks → state = `ended` → reset.
8. `_onCallEnded()` — same teardown (initiated by server).
9. Module-level subscription to `useChatSocket.on('call:*')` — registered once when the store initializes (StrictMode-safe, same pattern as the chat socket binding).

**FE — incoming call (`useIncomingCallStore.ts` + `IncomingCallModal.tsx`):**
1. **Store** — `{ pending: { callId, conversationId, mode, fromUserId, fromName } | null; setPending; clear; }`. Subscribed at module-level to `call:incoming`. Plays ringtone on set, stops on clear. Auto-clears after 45s if no action.
2. **Modal** — fixed full-screen card. Avatar + caller name + "Incoming video/voice call". Two buttons: green Accept (calls `useCall.accept(...)` then `clear()`) and red Decline (emits `call:reject` then `clear()`).

**FE — call view (`CallView.tsx` + `ParticipantTile.tsx`):**
1. **CallView** subscribes to `useCall`. Renders only when `state === 'in-call'`. Full-screen black backdrop, participant tiles in a CSS grid (`grid-cols-1` for 1, `grid-cols-2` for 2–4), local PiP in the corner, controls bar at the bottom.
2. **Controls bar** — three icon-buttons (mic, cam, hangup). Hangup is red (`bg-rose-600`).
3. **ParticipantTile** — `<video ref autoPlay playsInline />` bound to `peer.remoteStream` via `useEffect(() => { ref.current.srcObject = stream; }, [stream])`. Mute icon overlay when `peer.audio === false`. Greyed avatar fallback when `peer.video === false`.

**FE — call button (`CallButton.tsx` + `MessagesPage.tsx`):**
1. **CallButton** — two icon buttons (phone, camera). Disabled when:
   - active call already running (`useCall.state !== 'idle'`)
   - GROUP conversation with >4 members (`disabled` + tooltip "Limited to 4 participants in group calls")
2. Clicking starts the call (`useCall.start(conversationId, mode)`).

**FE — RequireAuth wiring (`RequireAuth.tsx`):**
1. Import `useIncomingCallStore` (module-side-effect wires the listener) just like `useChatSocket`.
2. Render `<IncomingCallModal />` and `<CallView />` once at the app shell level (visible app-wide).

**FE — ringtone (`utils/ringtone.ts`):**
1. Reuse the base64 WAV trick from `sound.ts`: synthesize a 1.5s two-tone (B♭ → F) tune once at module-load, store in a `<audio loop>` element.
2. Export `playRingtone()` and `stopRingtone()`.
3. Volume capped at 0.6.

**Docs (`user_manual.html`):**
1. Add a sub-entry under "Communication (chat)" → "Voice & Video Calls" with: starting a call (camera/phone button), answering an incoming call, ending a call, the 4-participant cap on groups, the "may not work on strict corporate networks" note (TURN-less limitation).

## 5. Acceptance Verification
| AC | Proof |
|---|---|
| 1 — DIRECT 1:1 video call works end-to-end | Manual: User A on Chrome, User B on Edge (same network or two browsers same machine). A clicks the video-call button on a DIRECT conv; B sees the IncomingCallModal + ringtone; B clicks Accept; both see each other's video and hear each other's audio within ~3s. Hangup from either side closes the call cleanly on both. |
| 2 — GROUP up to 4, 5th rejected | `gateway-calls.test.ts → "5th call:accept on a 4-participant group call → CALL_FULL"`. Manual: a GROUP convo with 5 members; 4 join the call; the 5th's accept is rejected with a toast "Call is full"; FE button is disabled with tooltip when the conversation already has >4 members in the *room* (server is the source of truth). |
| 3 — Hangup / disconnect within 5s | `gateway-calls.test.ts → "Socket-disconnect of a participant → others receive call:participant-left"`. Manual: in a 3-way call, kill one tab; within ~3s the other two see that participant's tile vanish + roster shrink. |
| 4 — Mute / cam-off propagates within 1s | Manual: in a 2-way call, toggle mute → other party's tile shows the mute icon within a frame; toggle cam-off → other party's tile shows greyed avatar (last frame is replaced with `null` track). |

## 6. Definition of Done
**DB:** no migrations (calls are ephemeral).
**BE:** in-memory `CallState` registry · 13 `call:*` event handlers in the gateway · server enforces the 4-participant cap + tenant + membership checks on every relay · disconnect cleanup tested · ~10 new gateway-calls tests + existing chat tests still green · ESLint + typecheck clean.
**FE:** `useCall` Zustand store managing local state + per-peer RTCPeerConnections + offer/answer/ICE relay · `IncomingCallModal` (app-wide, ringtone, accept/decline) · `CallView` (full-screen, gallery grid, local PiP, controls bar) · `ParticipantTile` (video / muted-icon / camera-off avatar fallback) · `CallButton` (phone + camera, disabled at 5+ members) · `RTC_CONFIG` with Google STUN · permission errors mapped to friendly toasts · `useChatSocket` carries the new events with no API change · web typecheck clean.
**Ship:** `user_manual.html` "Voice & Video Calls" section · Postman doc note on the new WS events · PR linked to Jira `12.6` with the explicit "no TURN, no SFU, mesh-capped-at-4" decision called out.

## 7. Notes / Decisions
- **Mesh, not SFU.** Caps participants at 4 (mesh's practical limit on 5–10 Mbps upload). Trade-off accepted: zero infra, zero cost, ship today; revisit when product asks for 10-person all-hands. The WebRTC mesh code is structured so that swapping in a LiveKit-style SFU later is a localized change in `useCall.ts` (peer-pair → server-pair) rather than a rewrite.
- **No TURN means ~10–15% of calls fail in strict-NAT scenarios.** Documented in the user manual ("may not work on some corporate networks"). Easy follow-up: install coturn on the existing API VPS, or point `RTC_CONFIG.iceServers` at Open Relay Project (no signup, free). Both are 30-min stories when we want them.
- **No `Call` table — calls are ephemeral.** State is in-memory only; API restart cancels in-flight calls. Buying call-history persistence costs (a) a migration, (b) a `Call` + `CallParticipant` table, (c) a "Calls" tab UI, (d) WS events to refresh that tab. Pure cost with no current consumer. Defer until we want missed-call notifications or billing.
- **Signaling rides the existing chat gateway.** No new auth surface. The relay rules ("must be a participant of `callId` to send `call:offer`") are the security boundary that keeps tenants isolated.
- **Server is a pure SDP/ICE relay — never inspects payload.** Means we don't constrain SDP shape, codec preferences, or anything else the browsers negotiate. WebRTC handles VP8/VP9/H.264 codec selection, DTLS-SRTP encryption, and NAT traversal out of the box.
- **Existing-participant-offers-new-joiner rule** avoids glare deterministically without comparing user IDs. The server's roster ordering (insertion order) is the source of truth: when a new userId appears, every existing participant fires an offer to them.
- **Mute = `track.enabled = false`. Cam-off = `replaceTrack(null)`.** No renegotiation needed for mute (it's a per-frame gate); cam-off via `replaceTrack` triggers a tiny renegotiation but is cleaner than freezing on the last frame. Both also emit `call:state` so the remote UI can render the mute / cam-off icons.
- **`getUserMedia` permission failures are user-actionable toasts**, not silent failures. The four named errors (`NotAllowedError` / `NotFoundError` / `NotReadableError` / generic) each map to a copy line.
- **45s ringer timeout.** If no one accepts in 45s, the call self-cancels (initiator emits `call:cancel`, server emits `call:ended`). Same window WhatsApp uses.
- **Group-call cap of 4 is enforced both client-side (UX) and server-side (security).** The server is the source of truth — the FE gate just keeps the button from looking enabled when it shouldn't be.
- **Local Picture-in-Picture is fixed bottom-right, 200×150.** Not draggable, not resizable. We can polish later if anyone asks.
- **Audio-only mode shows avatars instead of video.** Saves bandwidth; same protocol, just `getUserMedia({ video: false })`. Composer gets two buttons (phone for audio, camera for video).
- **No WebRTC codec preference forcing.** Browsers negotiate the best available; on modern Chromium that's VP9 or AV1, on Safari it's H.264. Forcing a codec is a useful debugging knob but not needed at MVP.
- **Connection-state UX.** Each `RTCPeerConnection` exposes `connectionState`. Tile shows a small "Connecting…" overlay while `connectionState === 'connecting'`; on `'failed'` we show a "Connection lost" overlay (the user can choose to leave). No automatic ICE-restart in this story.
- **Future TURN integration is one config swap.** Coturn install + add `{ urls: 'turn:turn.example.com', username: '...', credential: '...' }` to `RTC_CONFIG.iceServers`. Credentials should be **time-limited HMAC** (per Coturn's REST auth), not static — credentials story for that day.
- **Future SFU swap is localized.** When we want LiveKit, the change is: replace per-peer PCs in `useCall` with a single LiveKit Room object. The Zustand store shape, the UI components, and the call invite/accept flow all stay. Even the call gateway can stay as the *invite/accept* signaling, with LiveKit handling the *media* signaling separately.
- **The ringtone reuses the existing `sound.ts` user-gesture-unlock plumbing.** No new autoplay-policy headaches.
- **No screen share, no recording, no virtual backgrounds, no E2E encryption beyond DTLS-SRTP.** Each is its own future story; documented in §2 out-of-scope to prevent scope drift.
- **Plain WebRTC, no library.** No `simple-peer`, no `peerjs`, no LiveKit client. The native browser API is well-documented; mesh logic is ~150 lines in `useCall.ts`. A library would just hide ICE handling we want to control later when adding TURN.
