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

**Jira ID:** `12.4` · **Epic:** Chat System (Phase 3) · **Priority / Points:** `P2 | 5`
**Title:** Read Receipts + Typing Indicators + Sound notifications
**Description:** Show "seen" timestamps and "typing…" in real time. Sound with notification when a new message arrives at the receiver end.
**Acceptance Criteria:**
- AC1 — Given user B reads a message, When seen, Then user A sees "seen at HH:MM".
- AC2 — Given user B starts typing, When the typing event fires, Then "typing…" shows for A within 500ms.
- (Implicit, from the description) — Given user A receives a new message while NOT viewing the conversation (or the tab isn't focused), Then a short notification sound plays.

---

## 2. Context Check
- **What exists going in.** Story 12.3 left us with per-member `lastReadAt` on `ConversationMember` (foundation for read receipts), an HTTP `POST /chat/conversations/:id/read` endpoint that flips it, and an auto-mark-as-read effect on the FE that fires when a conversation opens. Real-time fan-out goes via per-conversation Socket.IO rooms; the gateway already handles `chat:message:new` + `chat:conversation:added` server-emit pushes. **No client-to-server WS events exist yet** — every interaction so far has been HTTP-driven, with WS push-only. This story changes that for typing (typing has no business reason to persist; writing a row + invalidating caches every keystroke would be wasteful).
- **Three features, one story — bundled because they share infra.** Read receipts + typing both ride the per-conversation room. Sound is a tiny client-only side-effect on the existing `chat:message:new` event. Splitting them produces three branches none of which would feel done — read receipts without the WS push aren't real-time; typing without the bus add-on doesn't work; sound without the existing `chat:message:new` is impossible. Bundle is right at 5 SP.
- **Read receipts (AC1) — push the read-marker change over WS.**
  - Today: `POST /chat/conversations/:id/read` flips my member's `lastReadAt` to `NOW()` and returns 204. The FE invalidates the conversations query so my unread count drops to 0 — but the **other** member doesn't learn about it until their next refresh. AC1 fails because A doesn't see "seen" until they refresh.
  - Fix: in `controller.ts::markRead`, after the service call succeeds, `emitToConversation(convoId, "chat:conversation:read", { conversationId, userId: ctx.userId, readAt: <timestamp> })`. Every member in the room (including the reader's other tabs) gets it.
  - **DTO change:** `ChatConversation.members` gains `lastReadAt: string | null` per member. The FE needs the initial state to render "seen" status on initial load (not just from live WS pushes for messages sent during the session). One field added to the existing `loadMembers` SELECT — no schema change.
  - **FE rendering — DMs vs groups.**
    - DM: under my last own-message, show "Seen HH:MM" iff the other member's `lastReadAt >= that message.createdAt`. If they haven't seen it yet, show nothing (an absence is the right tell — no UI clutter for unseen messages). The marker shows on **the last own-message only**, not every own-message — Slack/iMessage convention.
    - Group: show "Seen by N" under my last own-message where N = count of other members whose `lastReadAt >= message.createdAt`. Click → small popover with the names + their seen times. Out of scope per the AC ("user A sees 'seen at HH:MM'" — singular implies DM-style); we'll show "Seen by N" without the popover this story (cheap to render, doesn't sprout new components). Popover is a small follow-up.
  - **Live update path:** WS handler in `MessagesPage` listens to `chat:conversation:read`; on receive, patches the conversations cache to bump that member's `lastReadAt`. The MessageThread re-renders and the "Seen at" marker appears under my last sent message.
- **Typing indicators (AC2) — first client-to-server WS events in this codebase.**
  - **Why WS, not HTTP.** Typing is fire-and-forget per-keystroke; an HTTP roundtrip per character would melt the API and make sub-500ms latency impossible. WS is the right substrate.
  - **Two events:**
    - Client → server: `chat:typing` with `{ conversationId }`. Sent on each keystroke after a 2s throttle (server's TTL is 5s, so re-emitting every 2s while typing keeps the indicator alive without chatter). The handler validates membership (defense in depth — a malicious client can't spoof a typing indicator into a conversation they don't belong to), then broadcasts `chat:typing:from` to the conversation room (excluding the sender's own sockets).
    - Server → client: `chat:typing:from` with `{ conversationId, userId, name, expiresAt }`. The client renders "<name> is typing…" and auto-hides after `expiresAt` passes (typically 5s after the last event). New events from the same user just refresh the timer.
  - **No `chat:typing:stop` event.** Time-based auto-hide is simpler and equivalently good — Slack/Discord both do it this way. The composer's "user stopped typing" signal is a no-event; receivers just see the indicator vanish after the TTL.
  - **Membership check on every emit — wrap socket-event handlers in a defense-in-depth scope.** The plan from Story 12.1+12.2 noted this would land when we added WS-side handlers; this is the moment. The typing handler does an inline Zod parse + a `rawPrisma().conversationMember.findUnique({...})` membership check; if the validation or the check fails, the event is dropped + logged at `warn`. WS has no first-class error response — silent drop is the right shape.
  - **Tenant context for handler-driven DB reads.** When the typing handler validates membership it filters by `(conversationId, userId)` which is uniquely owned — no tenant scope needed for this narrow path. If a future WS handler does a multi-row read on a tenant-scoped table (e.g. typing-broadcast-with-recipient-list), wrap the body in `tenantContext.run({ tenantId, userId, role }, ...)` (same pattern as `requireTenant`). Documented hook in `gateway.ts`.
  - **Group typing UX — multi-typer composition.**
    - 1 typer: `Alice is typing…`
    - 2 typers: `Alice and Bob are typing…`
    - 3+: `Alice, Bob, and 2 others are typing…`
  - The `…` is animated (three pulsing dots) so it reads as live, not stuck.
- **Sound notifications (implicit AC, from the description).**
  - **Trigger logic:** play on `chat:message:new` arrival when ALL of: (a) the sender is NOT me, (b) the user hasn't muted via the in-page toggle, (c) EITHER the conversation isn't currently open OR `document.hasFocus() === false`. Open + focused = the user is obviously seeing it; no point chiming.
  - **Asset:** a single short OGG file (~10 KB), bundled in `apps/web/public/chat-notification.ogg`. Pre-loaded into a single `Audio` instance at module load so playback is instant. Volume capped at 0.5 to avoid jump-scaring users.
  - **Mute toggle:** small bell icon in the MessagesPage header, persisted in `localStorage` under `crm.chat.muted = "true"`. Toggling it shows a sonner toast confirming the change. Default = unmuted (chimes on).
  - **Browser autoplay policy.** Modern browsers block `audio.play()` until the user has interacted with the page. We catch the rejection silently — first chime might be missed on a fresh page load, but every subsequent one works because by then the user has clicked something.
  - **No browser Notifications API push.** Out of scope — the description says "sound", not desktop notifications. Adding `new Notification(...)` would need a permissions prompt + service-worker plumbing; separate story (call it 12.5).
- **Out of scope:**
  - **Group "seen by" detail popover** (click → list of members + their seen times). Story shows "Seen by N" without click-through; popover is a small follow-up.
  - **Browser desktop notifications API** (`Notification.permission`, `new Notification(...)`). Sound is the only out-of-app channel this story.
  - **Per-conversation mute** ("mute #sales but not #engineering"). Today's mute is page-wide.
  - **Typing throttle on the server** (rate-limit per socket). The 2s client-side throttle is sufficient at our scale; revisit if abuse appears.
  - **Read-receipts opt-out** ("don't show others when I've read their messages"). Slack and iMessage have this; out of scope. Future preference under Story 9.5's `NotificationPreference` table.
  - **Typing indicator persistence** (no DB rows ever).
  - **Marking individual messages as seen** (marks are per-conversation only — opening reads everything in one shot).
  - **Cross-conversation "all clear"** (no global "mark all seen" button).
  - **Push notifications for offline users** (the existing in-app notification center 9.4 path — not extended for chat in this story).

## 3. Files to Touch
| Layer | Path |
|---|---|
| API (modify) | `apps/api/src/modules/chat/service.ts` (`loadMembers` returns `lastReadAt`; `markRead` returns `{ readAt: Date }` so the controller can include it on the emit) · `apps/api/src/modules/chat/controller.ts::markRead` (emit `chat:conversation:read` to the room after the service call) · `apps/api/src/shared/chat/gateway.ts` (register `chat:typing` handler in `io.on('connection')`; small inline Zod parse + membership check + room broadcast excluding sender) |
| Shared types | `packages/shared-types/src/chat.ts` (`ConversationMember.lastReadAt: string \| null`; new event names `CHAT_EVENTS.CONVERSATION_READ` + `TYPING` + `TYPING_FROM`) |
| API tests | `modules/chat/chat-read-receipts.test.ts` (~3 cases: mark read populates lastReadAt; member.lastReadAt round-trips on conversation list; controller emits chat:conversation:read on read) · `shared/chat/gateway-typing.test.ts` (~3 cases — real Socket.IO server: A emits chat:typing → B receives chat:typing:from within 500ms; non-member's chat:typing → no broadcast + warn log; bad-payload → silently dropped) |
| FE (new) | `apps/web/src/features/chat/utils/sound.ts` (preloaded `Audio` instance + `playMessageChime()` with autoplay-rejection swallowed) · `apps/web/src/features/chat/utils/muteStore.ts` (Zustand store backed by localStorage `crm.chat.muted`) · `apps/web/src/features/chat/components/TypingIndicator.tsx` (renders "<X> is typing…" with animated dots) · `apps/web/src/features/chat/components/SeenReceipt.tsx` (renders "Seen HH:MM" or "Seen by N" under the last own-message) · `apps/web/src/features/chat/socket/useTypingStore.ts` (per-conversation typers map, expires entries on TTL via 1s tick) · `apps/web/public/chat-notification.ogg` (small chime asset) |
| FE (modify) | `apps/web/src/features/chat/socket/useChatSocket.ts` (expose `emit(event, payload)` so the composer can fire `chat:typing`) · `apps/web/src/features/chat/components/MessageComposer.tsx` (throttled `chat:typing` emit on keystroke; reset on send) · `apps/web/src/features/chat/components/MessageThread.tsx` (render `<TypingIndicator>` at the bottom of the message list; render `<SeenReceipt>` under the last own-message) · `apps/web/src/features/chat/pages/MessagesPage.tsx` (subscribe to `chat:conversation:read` + `chat:typing:from`; bell-icon mute toggle in the header; play sound on `chat:message:new` per the trigger rules) |
| Postman | EPIC 12 — note that `/read` now also broadcasts WS event `chat:conversation:read`; no new HTTP routes |

## 4. Implementation Steps

**BE — service + controller:**
1. **`service.ts::loadMembers`** — extend the SELECT to include `lastReadAt`; map to `lastReadAt: r.lastReadAt ? r.lastReadAt.toISOString() : null` in the DTO.
2. **`service.ts::markRead`** — change the return type from `Promise<void>` to `Promise<{ readAt: Date }>`; capture the `new Date()` you set, return it. Existing callers that discard the result keep working.
3. **`controller.ts::markRead`** — capture the returned `readAt`, then:
   ```ts
   emitToConversation(req.params.id!, "chat:conversation:read", {
     conversationId: req.params.id!,
     userId: req.context!.userId,
     readAt: readAt.toISOString(),
   });
   ```
4. No new HTTP routes.

**BE — gateway typing handler:**
1. **`shared/chat/gateway.ts`** — inside `io.on('connection', (socket) => {...})` after the room joins, register the typing handler. Inline implementation (small, ad-hoc; no need to build a generic onAuthedSocketEvent helper for one event):
   ```ts
   socket.on("chat:typing", async (payload: unknown) => {
     const parsed = z.object({ conversationId: z.string().uuid() }).safeParse(payload);
     if (!parsed.success) return; // bad payload — silent drop
     const { conversationId } = parsed.data;
     const { userId } = socket.data as SocketAuthData;
     // Membership check — defense in depth.
     const member = await rawPrisma().conversationMember.findUnique({
       where: { conversationId_userId: { conversationId, userId } },
       select: { userId: true },
     });
     if (!member) {
       logger.warn({ userId, conversationId }, "chat: typing from non-member dropped");
       return;
     }
     // Cache name on the socket so we don't hit the DB per keystroke.
     let name = (socket.data as { name?: string }).name;
     if (!name) {
       const u = await rawPrisma().user.findUnique({
         where: { id: userId },
         select: { name: true, email: true },
       });
       name = u?.name ?? u?.email ?? "Someone";
       (socket.data as { name?: string }).name = name;
     }
     // socket.to() excludes the originator — what we want.
     socket.to(`conversation:${conversationId}`).emit("chat:typing:from", {
       conversationId,
       userId,
       name,
       expiresAt: new Date(Date.now() + 5_000).toISOString(),
     });
   });
   ```

**FE — utilities first:**
1. **`utils/muteStore.ts`** — Zustand store with `{ muted: boolean, toggle() }`, initial state read from `localStorage.getItem("crm.chat.muted") === "true"`, toggle persists to localStorage.
2. **`utils/sound.ts`**:
   ```ts
   const audio = typeof Audio !== "undefined" ? new Audio("/chat-notification.ogg") : null;
   if (audio) { audio.volume = 0.5; audio.preload = "auto"; }
   export function playMessageChime(): void {
     if (!audio) return;
     audio.currentTime = 0;
     void audio.play().catch(() => {
       // Autoplay rejected — first user interaction unblocks future plays.
     });
   }
   ```
3. **`socket/useTypingStore.ts`** — per-conversation `Map<convoId, Map<userId, { name, expiresAt }>>` Zustand store; `setTyper(convoId, userId, name, expiresAt)` adds/refreshes; a 1s `setInterval` (started once at module load) prunes expired entries; selector hook `useTypers(convoId)` returns the active list, sorted by `name`.

**FE — composer typing emit:**
1. **`MessageComposer.tsx`** — add a throttled typing emitter:
   ```ts
   const emit = useChatSocket((s) => s.emit);
   const lastEmitRef = useRef(0);
   function maybeEmitTyping() {
     const now = Date.now();
     if (now - lastEmitRef.current < 2_000) return; // 1 emit per 2s max
     lastEmitRef.current = now;
     emit("chat:typing", { conversationId });
   }
   ```
   Call from `onChange` (every change to the textarea). Reset `lastEmitRef.current = 0` on successful send so an immediate post-send keystroke triggers the next emit.

**FE — useChatSocket emit method:**
1. **`socket/useChatSocket.ts`** — extend the State type with `emit: (event: string, payload: unknown) => void`; implementation no-ops if no socket. Tiny addition.

**FE — MessageThread renderers:**
1. **`SeenReceipt.tsx`** (new) — props `{ message: ChatMessage, members: ConversationMember[], myUserId: string, isGroup: boolean }`. Returns null unless `message.senderId === myUserId`. For DM (`!isGroup`): show "Seen HH:MM" when other member's `lastReadAt >= message.createdAt`. For groups: count `members.filter(m => m.userId !== myUserId && m.lastReadAt && m.lastReadAt >= message.createdAt).length`; show "Seen by N" if N > 0. Returns null if N === 0.
2. **`TypingIndicator.tsx`** (new) — props `{ typers: { userId: string, name: string }[] }`. Returns null if empty. Renders the composed string with three animated pulsing dots (CSS keyframes for the dot opacity).
3. **`MessageThread.tsx`** — find the index of the LAST message I sent; render `<SeenReceipt>` under it only. Append `<TypingIndicator typers={...}>` at the bottom of the message list (positioned just above the composer; scrolls with the thread). Subscribe to the typing store with `useTypers(conversationId)` for the list.

**FE — MessagesPage WS subscriptions + sound:**
1. **`MessagesPage.tsx`** — extend the existing `chat:message:new` handler:
   ```ts
   const muted = useMuteStore((s) => s.muted);
   // ... in the chat:message:new handler:
   const isMine = msg.senderId === me?.id;
   const inOpenConvo = msg.conversationId === conversationId;
   const tabFocused = typeof document !== "undefined" && document.hasFocus();
   if (!isMine && !muted && (!inOpenConvo || !tabFocused)) {
     playMessageChime();
   }
   ```
2. New subscriptions for `chat:conversation:read` (patches the conversations cache: bump that member's `lastReadAt`) and `chat:typing:from` (feeds the typing store via `setTyper`).
3. Add a bell-icon mute toggle to the page header (next to the existing "Live"/"Connecting…" status pill). Sonner toast on toggle.

**Tests:**
1. **`chat-read-receipts.test.ts`** (~3 cases):
   - `POST /chat/conversations/:id/read` populates my member's `lastReadAt` (already exists in `chat-messages.test.ts`; reframe under this story).
   - `GET /chat/conversations` returns `members[].lastReadAt` (new field round-trip).
   - The controller emits `chat:conversation:read` on read — verified via real-Socket.IO integration: A connected, B sends, A reads → A's other tab + B's socket both receive `chat:conversation:read`. Asserted via the same shape as `gateway-integration.test.ts`.
2. **`gateway-typing.test.ts`** (~3 cases — real Socket.IO + 2 clients):
   - **AC2**: A and B both connected; A emits `chat:typing` for the shared convo → B receives `chat:typing:from` within 500ms with `{ conversationId, userId: A.id, name: A.name, expiresAt }`. A's own socket does NOT receive its own typing event back.
   - Non-member emits `chat:typing` → no broadcast (no events received by anyone in the room) + the dropped event logged at `warn`.
   - Bad payload (missing `conversationId`) → silently ignored, no broadcast.

## 5. Acceptance Verification
| AC | Proof |
|---|---|
| 1 — B reads A's message → A sees "Seen HH:MM" | `chat-read-receipts.test.ts → "controller emits chat:conversation:read"` + `chat-read-receipts.test.ts → "members[].lastReadAt round-trips on list"` give the BE proof. FE manual: log in as A and B in two tabs; A sends to B; B opens the conversation → A's tab shows "Seen HH:MM" under their last sent message within ~200ms. |
| 2 — B types → A sees "typing…" within 500ms | `gateway-typing.test.ts → "AC2 — A→B typing within 500ms"` proves the WS transit. FE manual: open the same convo in two tabs; type in one → "<name> is typing…" appears in the other within visible-instant. |
| (implicit) — sound on new message when not viewing | Manual: open the convo in tab 1 (focused) → no chime when you receive (you're seeing it). Switch focus away (cmd-tab) → next message chimes. Open `/chat-notification.ogg` in DevTools → asset loads. Toggle the bell-mute → no chime. |

## 6. Definition of Done
**BE:** `loadMembers` returns `lastReadAt`; `markRead` controller broadcasts `chat:conversation:read`; gateway registers a `chat:typing` handler with Zod validation + membership check + room broadcast (excluding sender) + cached display-name lookup; ~6 new tests + existing 400 still green; ESLint + typecheck clean.
**FE:** throttled `chat:typing` emit on keystroke (2s throttle); `<TypingIndicator>` composing 1/2/3+ typers with animated dots; `<SeenReceipt>` under the last own-message (DM: "Seen HH:MM"; group: "Seen by N"); pre-loaded chime plays on `chat:message:new` per the trigger rules (not mine, not muted, not in-focus-and-open); bell icon mute toggle in the chat header (localStorage-persisted, sonner toast on toggle); web typecheck clean.
**Ship:** Postman EPIC 12 description for `/read` notes the WS broadcast (no new routes); `chat-notification.ogg` asset added to `apps/web/public/`; PR linked to Jira `12.4`.

## 7. Notes / Decisions
- **First client-to-server WS events.** Until now, the gateway has been push-only — every client-initiated state change went via HTTP. Typing breaks that pattern because per-keystroke HTTP would melt the API and the latency would blow AC2's <500ms. The inline Zod-validate + membership-check pattern in this story is the seam every future client→server event will use — typing today, presence pings tomorrow, message-edit acks later. If a third such handler arrives, refactor into an `onAuthedSocketEvent(socket, event, schema, handler)` helper at that point — premature abstraction now.
- **Typing throttled at 2s on the client; TTL'd at 5s on the receiver.** The 3s window between "last emit" and "TTL expiry" means stopped-typing auto-clears within ~5s of the last keystroke without any explicit "stopped typing" event. Slack/Discord both use this pattern. Cheaper than tracking precise stop events and equivalently good UX.
- **Read receipts under the last own-message only.** Showing "Seen at" under every read message is visual noise; iMessage and Slack both anchor it to your most recent. The read-marker is per-conversation anyway (one `lastReadAt`), so per-message receipts would just be derived from the same data with extra clutter.
- **Group "Seen by N" ships without click-through this story.** A popover that lists names + their seen times is a worthwhile follow-up but not in the AC. Adding it now ships UI we'd otherwise sit on while the test suite catches up.
- **Sound only plays when not-mine AND (not-open OR not-focused).** The "I'm clearly looking at this" case is muted; the "I'm in another tab / on another conversation" case chimes. The bell mute is the override for users who hate ambient sound.
- **Asset: single bundled OGG.** ~10 KB. Inlined into `/public/`. No CDN, no streaming — chimes need to play instantly, network round-trip would defeat the purpose.
- **Autoplay rejection swallowed.** Browsers gate `audio.play()` on prior user interaction. The first chime on a freshly-loaded tab might be missed; every subsequent one works. We don't surface this — sonner toasts about silently-failing audio would be more annoying than the missed chime.
- **No browser Notifications API push (separate story).** Adds permissions UX, service-worker plumbing, and a different threat model (notifications fire even when the SPA tab is closed). Story 12.5 territory.
- **No per-conversation mute.** Today's mute is global per-tab. Per-channel mute slots into the `NotificationPreference` table from Story 9.5 — slot it in when noisy channels start hurting.
- **Read-receipts opt-out — not in this story.** Slack/iMessage offer "don't tell others when I've read their messages" toggles. Useful and worth adding, but it's a preference UI + a per-tenant policy question, not a chat-infra question. Future story.
- **Tenant context for WS handlers — narrow path used here.** The typing handler does ONE membership check via `rawPrisma()` filtered by `(conversationId, userId)`. No tenant ALS needed for that path. When a future WS handler does a multi-row read on a tenant-scoped table, wrap it in `tenantContext.run({ tenantId, userId, role }, ...)` (same pattern as `requireTenant` middleware).
- **Sender excluded from typing broadcast.** `socket.to('room').emit(...)` excludes the originating socket; the typer's other tabs/devices don't see "I am typing…" loops back to themselves. Standard Socket.IO pattern.
- **`lastReadAt` on the conversation DTO, not a separate endpoint.** One join (members) returning the field eliminates a per-render N+1 the FE would otherwise need. The DTO grows by one nullable string per member.
- **Typing store as Zustand, not React Query.** React Query is for server state with persistence; typing is purely ephemeral and per-conversation, lifetime ~5s. Zustand singleton with a 1s prune tick is simpler and avoids polluting the query cache.
