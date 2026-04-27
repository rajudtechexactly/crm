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

**Jira ID:** `12.1 + 12.2` · **Epic:** Chat System (Phase 3) · **Priority / Points:** `P0 | 13`
**Title:** WebSocket Gateway + 1-on-1 Direct Messages — authenticated Socket.IO with per-tenant rooms; first feature is DMs persisted in `messages`
**Description:** Authenticated Socket.IO gateway with per-tenant rooms, plus the first chat feature it supports — direct messages persisted in `messages`. The gateway is plumbing with no user value alone, so it ships together with DMs.
**Acceptance Criteria:**
- AC1 — Given a logged-in user, When the WS connects with a JWT, Then they are joined to the `tenant:{id}` room.
- AC2 — Given an invalid JWT, When the WS connects, Then the connection is refused.
- AC3 — Given two users in the same tenant, When user A sends a DM to B, Then B receives it in real time and the message persists.
- AC4 — Given B is offline, When the DM is sent, Then on B's reconnect the message appears in history.

---

## 2. Context Check
- **What exists going in.** JWT auth with `actor: 'tenant' | 'platform'` (apps/api/src/shared/jwt.ts) — `signAccess({sub, tenantId, role})` issues a 7d token; `verifyAccess` returns `{ actor: 'tenant', sub, tenantId, role }` or `{ actor: 'platform', sub }`. Express HTTP API on `:4000` mounted via `app.listen(port, callback)` — the returned Node `http.Server` is what Socket.IO attaches to. The React SPA already uses Zustand for auth state (`shared/auth/store`) and React Query for HTTP. In-app notifications (Story 9.4) poll every 30s on the bell — chat is the FIRST real push channel; once it lands, the bell-poll pattern becomes the obvious thing to migrate later. Tenant scoping: extension auto-injects `tenantId` on TENANT_SCOPED_MODELS via AsyncLocalStorage; the WS layer must establish the same ALS scope when handling socket events that touch the DB.
- **Two stories, one PR — bundle deliberate.** AC1 + AC2 (gateway plumbing) are unobservable without a payload to deliver; AC3 + AC4 (DMs) need the gateway to deliver real-time. Splitting them produces two branches that can't be merged independently because the gateway tests need DMs to assert delivery, and the DM tests need the gateway to assert real-time receipt. Per the description: "The gateway is plumbing with no user value alone, so it ships together with DMs."
- **Library choice — `socket.io` (server) + `socket.io-client` (web).** Not native `ws` despite the smaller surface. Three concrete wins: (a) **rooms** — `socket.join('tenant:'+id)` makes per-tenant fan-out a one-liner instead of "track all sockets in a Map keyed by tenant"; (b) **automatic reconnect with backoff** on the client + replay of pending emits; (c) **transports fallback** (websocket → long-poll) for users behind corporate proxies that block WS. The cost is ~50KB of client JS + a non-standard wire protocol — fine for an SPA where bundle is already 200KB+ and the server isn't intended to talk to non-Socket.IO clients.
- **Auth handshake — JWT in the connect-time `auth` payload, NOT in the query string.** Socket.IO's connect handshake supports `io(url, { auth: { token } })`; the server reads `socket.handshake.auth.token` in middleware. Avoid query-string tokens because they leak into proxy logs and browser history. Middleware shape:
  ```ts
  io.use((socket, next) => {
    const raw = socket.handshake.auth?.token;
    if (!raw) return next(new Error("UNAUTHORIZED"));
    let payload: ReturnType<typeof verifyAccess>;
    try { payload = verifyAccess(raw); } catch { return next(new Error("UNAUTHORIZED")); }
    if (payload.actor !== "tenant") return next(new Error("FORBIDDEN_ACTOR"));
    // Stash the tenant context on the socket for downstream handlers.
    socket.data.userId = payload.sub;
    socket.data.tenantId = payload.tenantId;
    socket.data.role = payload.role;
    next();
  });
  ```
  Refusal is `next(new Error(...))` — Socket.IO turns that into a `connect_error` on the client side. The client surfaces a toast and bounces to /login on `UNAUTHORIZED`.
- **Why platform actors are refused.** Platform admins (`actor: 'platform'`) don't have a `tenantId` and don't belong in any tenant's chat. The middleware rejects them explicitly with `FORBIDDEN_ACTOR`. If we later want a platform-wide ops chat, that's a separate namespace + separate auth path.
- **Per-tenant rooms + per-user rooms.** On connect, after auth:
  - `socket.join('tenant:' + tenantId)` — for tenant-wide broadcasts (announcements, future features).
  - `socket.join('user:' + userId)` — for direct messages. DMs emit to `'user:' + recipientId` so they land on every device the recipient has open.
  - The connect handler logs `socket.id`, tenantId, userId at info; disconnect logs the same with reason.
  - **Why both rooms:** tenant room is the obvious organizational unit (AC1 names it explicitly); user room is the natural delivery target for DMs (one user can have multiple sockets if logged in on phone + laptop).
- **Schema — single `messages` table for DMs (no Conversation/ChatRoom yet).** Group messages need a Conversation/Members shape, but the ACs are DM-only. Adding Conversation now would mean writing migrations + service code we'd have to revisit when groups actually arrive.
  ```prisma
  model Message {
    id          String    @id @default(uuid()) @db.Uuid
    tenantId    String    @map("tenant_id") @db.Uuid
    senderId    String    @map("sender_id") @db.Uuid
    recipientId String    @map("recipient_id") @db.Uuid
    body        String    @db.VarChar(4000)
    readAt      DateTime? @map("read_at") @db.Timestamptz(6)
    createdAt   DateTime  @default(now()) @map("created_at") @db.Timestamptz(6)

    sender    User @relation("messagesSent",     fields: [senderId],    references: [id])
    recipient User @relation("messagesReceived", fields: [recipientId], references: [id])

    @@index([tenantId, recipientId, createdAt])
    @@index([tenantId, senderId, createdAt])
    @@index([tenantId, recipientId, readAt])    // for unread counts
    @@map("messages")
  }
  ```
  - Tenant-scoped (added to `TENANT_SCOPED_MODELS`) — auto-isolation on every read/write.
  - `recipientId NOT NULL` — DMs only. When groups land, add `chatRoomId String?` + a `ChatRoom` model + migrate. Until then, `(senderId, recipientId)` is the conversation key.
  - `body VarChar(4000)` — messages are short; cap to keep payload sane and prevent abuse. UI can chunk if needed. Truncation is a server-side reject (422), not silent.
  - Three indexes cover the three hot reads: recipient inbox (newest first), sender outbox (newest first), and unread badge (`COUNT(*) WHERE recipientId=$me AND readAt IS NULL`).
  - **No `editedAt` / `deletedAt` columns.** Out of scope; future story for edit/delete adds them. Until then DMs are append-only — matches Slack-Free / Linear-style behavior; users can re-send to correct.
- **HTTP for send, WS for receive — the canonical chat shape.**
  - **`POST /chat/messages`** — body `{ recipientId, body }`. Server validates (recipient is in same tenant, not yourself, body 1–4000 chars), inserts the row, returns 201 with the DTO. THEN emits `chat:message:new` to `'user:' + recipientId` AND `'user:' + senderId` (so sender's other tabs/devices update too). The HTTP path is the source of truth; WS is the push channel.
  - **`GET /chat/messages?withUserId=:id&page=&limit=`** — paginated history with one user. `WHERE tenantId=:t AND ((senderId=:me AND recipientId=:withUser) OR (senderId=:withUser AND recipientId=:me)) ORDER BY createdAt DESC LIMIT :limit OFFSET :offset`. Default limit 50, max 200.
  - **`GET /chat/conversations`** — list of unique counterparts the caller has DM'd or been DM'd by, with last message preview + unread count. One SQL: `DISTINCT ON ((LEAST(senderId, recipientId), GREATEST(senderId, recipientId)))` ordered by createdAt DESC. Cap at 100 for now (no pagination — chat partner counts are small in B2B SMB).
  - **`POST /chat/messages/:id/read`** — sets `readAt = NOW()` if null and the caller is the recipient. Idempotent. Doesn't emit anything for now (read receipts UI out of scope).
  - **Why HTTP for send, not a WS event:** WS connection can drop mid-send and the client doesn't know whether the server got the message; HTTP request/response is well-understood, validation is identical to the rest of the API, axios interceptor handles auth refresh + envelope unwrap + error toasts. Slack and Linear use the same shape — WS is push-only.
- **Real-time delivery — direct `io.to('user:'+id).emit(...)` after the INSERT commits.**
  - Inside the controller (after `service.send` returns the persisted DTO):
    ```ts
    chatGateway().emitToUser(message.recipientId, "chat:message:new", message);
    chatGateway().emitToUser(message.senderId,    "chat:message:new", message);
    ```
  - The emit happens AFTER the DB write succeeds — if the INSERT fails, no emit. If the emit fails (e.g., gateway not initialized), the message is still persisted; recipient sees it on next reconnect (AC4 satisfied via history fetch).
  - **Single-process delivery only this story.** Multi-process scale needs the Socket.IO Redis adapter (`@socket.io/redis-adapter`) so an emit from API process A reaches sockets connected to process B. Adding it later is `io.adapter(createAdapter(redisClient))` — one line. Documented in §7.
- **Payload shapes (typed in `packages/shared-types/src/chat.ts`):**
  ```ts
  export interface ChatMessage {
    id: string;
    senderId: string;
    senderName: string | null;
    recipientId: string;
    body: string;
    readAt: string | null;
    createdAt: string;
  }
  export interface ChatConversation {
    counterpartId: string;
    counterpartName: string | null;
    counterpartEmail: string;
    lastMessage: string;
    lastMessageAt: string;
    lastMessageFromMe: boolean;
    unreadCount: number;
  }
  ```
- **Tenant-context propagation in WS event handlers.** When a socket handler touches the DB (e.g., a future "typing" indicator that writes to `chat_typing`), the Prisma extension's `tenantContext` ALS won't be populated — sockets aren't HTTP requests. **Solution:** wrap every socket-event handler in `tenantContext.run({ tenantId, userId, role }, ...)` using the values stashed in `socket.data`. For THIS story, the only DB writes happen via the HTTP `/chat/messages` route which already has the ALS scope from `requireTenant` middleware — so the gateway itself doesn't need to wrap anything yet. Documented as a hook for future event handlers.
- **Lifecycle wiring (`server.ts`).**
  - Replace `app.listen(...)` with `const httpServer = createServer(app); httpServer.listen(...)`.
  - `const io = new Server(httpServer, { cors: { origin: config.corsOrigins, credentials: true } })`.
  - Install the auth middleware + connect handler.
  - Export `io` via a lazy getter (`chatGateway()` in `apps/api/src/shared/chat/gateway.ts`) so the chat controller can emit without circular imports.
  - On SIGTERM/SIGINT shutdown: `io.close()` BEFORE `httpServer.close()` so socket clients get a clean disconnect rather than ECONNRESET.
- **Test strategy — three layers, no real broker / Redis.**
  - **(1) Unit — gateway auth middleware.** `gateway-auth.test.ts` instantiates the middleware function directly, builds fake socket objects with valid/invalid/platform tokens, asserts `next` was called with no error / with `UNAUTHORIZED` / with `FORBIDDEN_ACTOR`. No real Socket.IO server.
  - **(2) Integration — full WS lifecycle.** `gateway-integration.test.ts` boots a real Socket.IO server on a random port, connects with `socket.io-client`, asserts (a) valid JWT → connects, server log shows the user in `tenant:{id}` room, (b) invalid JWT → `connect_error` event fires, (c) two clients in same tenant: A's HTTP send → B's `chat:message:new` event fires within 200ms.
  - **(3) HTTP — DM CRUD.** `chat-messages.test.ts` (vitest + supertest) covers: send happy path persists + returns 201, send to recipient in different tenant → 404 (cross-tenant blocked), send to self → 422, body too long → 422, history fetch returns paginated + sorted DESC, conversations list returns one entry per counterpart with last message + unread count.
  - **AC4 (offline → history)** is a pure HTTP test: A sends while B has no socket connected, B fetches `GET /chat/messages?withUserId=A` → message appears. The "B reconnects" framing isn't a different code path — there's no per-user buffer of undelivered events; on reconnect the client just re-fetches history.
- **Frontend — single `/messages` page with split layout.**
  - **Sidebar:** new "Messages" entry under "Communicate" section with `MessageSquare` icon. Unread badge from `useChatUnreadCount()` (polls `GET /chat/conversations` every 60s for the unread count sum, OR — once the WS is connected — increments locally on `chat:message:new`).
  - **Page layout:** left rail (320px) = conversation list; right pane = active conversation thread + composer.
  - **Conversation list (`ConversationList.tsx`):** scrollable list of `<ConversationListItem>` components. Each shows counterpart name + last message preview (truncated) + relative time + unread dot. Click → sets active counterpart in URL `/messages/:counterpartId`.
  - **Thread (`MessageThread.tsx`):** chronological list (oldest at top, newest at bottom), virtualized only if needed (cap initial fetch at 50; "Load more" button fetches the next page). Auto-scroll to bottom on initial load + on new message; respect "user scrolled up" — don't yank them down if they've scrolled to read history. Sender's own messages right-aligned with brand-tinted bubble; recipient's left-aligned with slate bubble.
  - **Composer (`MessageComposer.tsx`):** textarea (auto-grow up to 5 lines) + Send button. Enter sends; Shift+Enter for newline. Disabled while sending; sonner error toast on failure (recipient not found, body too long).
  - **Real-time hook (`useChatSocket.ts`):** Zustand store managing the singleton socket. Connects on mount when authed, reconnects on token refresh, exposes `on(event, handler)` and `disconnect()`. The Messages page subscribes to `chat:message:new` and updates the React Query cache directly:
    ```ts
    useEffect(() => {
      return chatSocket.on("chat:message:new", (msg) => {
        // Append to thread cache for whoever the conversation is with.
        const counterpart = msg.senderId === currentUserId ? msg.recipientId : msg.senderId;
        qc.setQueryData(["chat", "messages", counterpart], (old) =>
          old ? { ...old, rows: [msg, ...old.rows] } : old);
        qc.invalidateQueries({ queryKey: ["chat", "conversations"] });
      });
    }, []);
    ```
  - **No new "Recent activity" widget on the dashboard for messages this story** — keep scope tight.
- **Out of scope (explicit so the story doesn't sprawl):**
  - **Group chats / multi-recipient conversations.** Despite the title's "/ Group messages" mention, the ACs are DM-only. Adding groups means a `ChatRoom` + `ChatRoomMember` schema + a different message routing model — its own story.
  - **Typing indicators.** Future story; needs a separate ephemeral channel + debouncing.
  - **Read receipts UI.** The `readAt` column ships and the `POST /:id/read` endpoint marks it; the FE just doesn't surface "seen by X at Y" to senders yet. Cleaner UI shape that benefits from product input — separate story.
  - **Presence (online / typing).** No per-user online state; conversation list shows who you've talked to, not who's online.
  - **Push notifications for offline DMs.** The 9.4 in-app notification center could fan out an entry for each DM, but that's a deliberate decision (volume could be high) — out of scope.
  - **Message edit / delete.** No `editedAt`/`deletedAt` columns; messages are append-only.
  - **Attachments / file uploads / images / emoji reactions / threading.** Future stories.
  - **Multi-process scaling via `@socket.io/redis-adapter`.** Single-process for now; one-line swap when we scale horizontally. Documented in §7.
  - **Search (`/chat/search?q=...`).** Future.
  - **Cross-tenant chat (e.g., a tenant's user chatting with a vendor in a different tenant).** Hard no — security model is per-tenant.
  - **Emit via the event bus (`chat.message.created` event → ChatBroadcaster consumer → Socket.IO emit).** Adds the EventOutboxPoller's 2s polling delay to every message, which kills the real-time feel. Direct intra-process emit-after-INSERT is the right shape for chat. The bus stays the right shape for cross-service / async fan-out (audit log, future analytics).

## 3. Files to Touch
| Layer | Path |
|---|---|
| Deps | `apps/api/package.json` (+ `socket.io`) · `apps/web/package.json` (already lists `socket.io-client` per stack note — confirm + install if missing) |
| DB | `packages/db/prisma/schema.prisma` (+ `Message` model · 3 indexes · two new User back-relations `messagesSent` / `messagesReceived`) · `packages/db/prisma/migrations/<ts>_add_messages/migration.sql` |
| API (new — gateway) | `apps/api/src/shared/chat/gateway.ts` (Socket.IO Server singleton + auth middleware + connect handler + `chatGateway()` accessor + `emitToUser(userId, event, payload)`) |
| API (modify) | `apps/api/src/shared/db.ts` (add `Message` to `TENANT_SCOPED_MODELS`) · `apps/api/src/server.ts` (replace `app.listen` with `createServer + httpServer.listen + new Server(...)`; install gateway middleware + handlers; `io.close()` on shutdown) |
| API (new — chat module) | `apps/api/src/modules/chat/{schema,service,controller,routes}.ts` (DM CRUD + history + conversations) |
| API (modify) | `apps/api/src/app.ts` (mount `/chat` router) |
| API tests | `shared/chat/gateway-auth.test.ts` (middleware unit — valid / invalid / platform actor) · `shared/chat/gateway-integration.test.ts` (real socket.io server + client; AC1 + AC2 + AC3 real-time delivery) · `modules/chat/chat-messages.test.ts` (HTTP CRUD + cross-tenant + history pagination + AC4 offline-then-history) · `modules/chat/chat-conversations.test.ts` (counterparts list + unread counts) |
| Shared types | `packages/shared-types/src/chat.ts` (`ChatMessage` + `ChatConversation` + WS event names) |
| FE (new — singleton socket store) | `apps/web/src/features/chat/socket/useChatSocket.ts` (Zustand singleton; connect on mount when authed; reconnect on token refresh; `on(event, cb)`) |
| FE (new — API hooks) | `apps/web/src/features/chat/api/useConversations.ts` · `useMessages.ts` · `useSendMessage.ts` · `useMarkMessageRead.ts` |
| FE (new — pages/components) | `apps/web/src/features/chat/pages/MessagesPage.tsx` · `components/{ConversationList,ConversationListItem,MessageThread,MessageBubble,MessageComposer,EmptyMessagesState}.tsx` |
| FE (modify) | `apps/web/src/app/Sidebar.tsx` (new "Messages" entry, `MessageSquare` icon, "Communicate" group; unread badge) · `apps/web/src/app/router.tsx` (`/messages` and `/messages/:counterpartId` under the AppShell + RequireAuth) |
| Postman | New folder `EPIC 12 — Chat` with: `POST /chat/messages`, `GET /chat/conversations`, `GET /chat/messages?withUserId=…`, `POST /chat/messages/:id/read` |

## 4. Implementation Steps

**Deps:**
1. `npm install -w @crm/api socket.io` · `npm install -w @crm/web socket.io-client` (skip if already in `apps/web/package.json`).
2. No `@types/...` packages needed — both libs ship their own types.

**DB:**
1. **Schema** — add `Message` model exactly as in §2; add `messagesSent` and `messagesReceived` back-relations on `User`.
2. **Migration** `<ts>_add_messages` — `CREATE TABLE messages (...)` + 3 indexes + 2 FKs (`sender_id` and `recipient_id` → `users.id ON DELETE CASCADE`).
3. **`shared/db.ts`** — add `'Message'` to `TENANT_SCOPED_MODELS`. (No `SOFT_DELETABLE_MODELS` change — messages are append-only this story.)

**BE — gateway (`shared/chat/gateway.ts`):**
1. Singleton wrapping a `Server` instance (the one from `socket.io`). Default state `null`; `initGateway(httpServer)` constructs it on boot, `chatGateway()` returns it (throws if not initialized).
2. **Auth middleware** as in §2 — reads `socket.handshake.auth.token`, runs `verifyAccess`, refuses non-tenant actors. Stashes `userId` / `tenantId` / `role` on `socket.data`.
3. **Connect handler:** `socket.join('tenant:' + socket.data.tenantId)`, `socket.join('user:' + socket.data.userId)`, info log. `socket.on('disconnect', (reason) => logger.info({...}, 'chat: disconnect'))`.
4. **`emitToUser(userId, event, payload)`** — convenience wrapper for `io.to('user:' + userId).emit(event, payload)`.
5. **No socket-event handlers yet** — DM send is HTTP, no WS-side `socket.on('chat:send', ...)` handler. Adding one would duplicate validation + auth-context plumbing. Server is push-only on this channel for now.

**BE — chat module (`modules/chat/`):**
1. **`schema.ts`** — Zod for the three request bodies/queries:
   - `sendMessageBodySchema = z.object({ recipientId: uuid, body: z.string().min(1).max(4000) })`.
   - `messageListQuerySchema = z.object({ withUserId: uuid, page: z.coerce.number().int().positive().default(1), limit: z.coerce.number().int().positive().max(200).default(50) })`.
   - `markReadParamsSchema = z.object({ id: uuid })`.
2. **`service.ts`:**
   - `send(ctx, { recipientId, body })` — validate recipient exists in same tenant via `findFirst({ where: { id: recipientId, tenantId: ctx.tenantId } })` (User isn't tenant-scoped automatically; explicit check is required). Throw 404 if not. Throw 422 if `recipientId === ctx.userId`. INSERT message, return DTO with `senderName` joined.
   - `listMessages(ctx, { withUserId, page, limit })` — paginated `(senderId=me ∧ recipientId=withUser) ∨ (senderId=withUser ∧ recipientId=me)` ORDER BY createdAt DESC. Returns `{ rows, meta: { total, page, limit } }`.
   - `listConversations(ctx)` — one row per unique counterpart. Uses two queries: (a) DISTINCT counterpart ids from messages where I'm sender-or-recipient, (b) for each counterpart, fetch the latest message + the unread count. (DISTINCT ON would be one query but harder to index; two-query approach is clearer + fine at our cardinality.)
   - `markRead(ctx, id)` — `updateMany({ where: { id, recipientId: ctx.userId, readAt: null }, data: { readAt: new Date() } })` — idempotent + only the recipient can mark.
3. **`controller.ts`** — standard envelope; `send` returns 201 + emits to gateway; others return 200.
   ```ts
   export async function send(req, res) {
     const dto = await service.send(req.context!, req.body);
     try {
       chatGateway().emitToUser(dto.recipientId, "chat:message:new", dto);
       chatGateway().emitToUser(dto.senderId,    "chat:message:new", dto);
     } catch (err) {
       // Gateway not initialized (e.g. in unit tests without server boot) — message
       // still persisted; recipient sees it on next history fetch (AC4).
       logger.warn({ err }, "chat: emit failed; message persisted");
     }
     created(res, dto);
   }
   ```
4. **`routes.ts`** — all routes behind `requireAuth + requireTenant`. POST `/messages`, GET `/messages`, POST `/messages/:id/read`, GET `/conversations`. Mount under `/chat` in `app.ts`.

**BE — server boot (`server.ts`):**
1. Replace `const server = app.listen(config.apiPort, () => {...})` with:
   ```ts
   import { createServer } from "node:http";
   import { initGateway, closeGateway } from "./shared/chat/gateway.js";
   const httpServer = createServer(app);
   initGateway(httpServer);
   const server = httpServer.listen(config.apiPort, () => { /* same boot log */ });
   ```
2. Shutdown: `void closeGateway();` BEFORE the existing `server.close(...)` so sockets get a clean disconnect.

**Tests:**
1. **`shared/chat/gateway-auth.test.ts`** (3 cases — pure unit, no real server) — invoke the auth middleware function directly with fake `socket` + `next`. Valid token → `next()` no error, `socket.data.userId` set. Invalid token → `next(Error('UNAUTHORIZED'))`. Platform actor token → `next(Error('FORBIDDEN_ACTOR'))`.
2. **`shared/chat/gateway-integration.test.ts`** (3 cases — real Socket.IO server on a random port via `httpServer.listen(0)`):
   - **AC1**: connect with valid JWT → `socket.connected === true`; assert via `io.in('tenant:'+tenantId).fetchSockets()` that the joined socket is there.
   - **AC2**: connect with invalid JWT → `connect_error` fires within 1s with `message === 'UNAUTHORIZED'`.
   - **AC3 real-time**: two clients (A and B), both connect; A `POST /chat/messages` via supertest; B receives `chat:message:new` event within 200ms with the right payload.
3. **`modules/chat/chat-messages.test.ts`** (~6 cases — HTTP only, no WS):
   - send happy path: 201, persists, response shape correct.
   - cross-tenant recipient → 404.
   - self-recipient → 422.
   - body > 4000 chars → 422.
   - history fetch: returns paginated DESC, total count correct.
   - **AC4** offline-then-history: A sends while B has no socket; B's HTTP `GET /chat/messages?withUserId=A` returns the message.
4. **`modules/chat/chat-conversations.test.ts`** (~3 cases): list returns one entry per counterpart with last-message + unread count; `markRead` flips `readAt` and the unread count drops to 0 on next list call; recipient-only mark-read (sender calling 204s but doesn't change anything).

**FE:**
1. **`useChatSocket.ts`** — Zustand store. State: `{ socket: Socket | null, status: 'idle'|'connecting'|'connected'|'error' }`. `connect(token)` instantiates `io(API_BASE, { auth: { token }, transports: ['websocket', 'polling'] })`; on `connect` flips status to 'connected'; on `connect_error` flips to 'error' + sonner toast; on `disconnect` flips to 'idle'. `disconnect()` cleans up. Singleton — bound to the auth lifecycle: on login → `connect(token)`; on logout → `disconnect()`.
2. **`api/use*.ts`** — standard React Query hooks pointing at `/chat/...`. Cache keys: `['chat','conversations']`, `['chat','messages', counterpartId]`. `useSendMessage` does an optimistic update (push the local message to the thread) and rolls back on error.
3. **`MessagesPage.tsx`** — `useEffect` registers a `chat:message:new` listener on the singleton socket. On event: if it's for the active conversation, prepend to the thread cache; always invalidate the conversations cache so the sidebar count updates.
4. **`ConversationList.tsx`** — fetches via `useConversations()`, renders `<ConversationListItem>` for each. Empty state: illustration + "Start a conversation" CTA (links to `/team`).
5. **`MessageThread.tsx`** — fetches via `useMessages(counterpartId)`. Auto-scroll to bottom on initial load + on new message UNLESS the user has scrolled up (track a `userScrolledUp` ref). Bubble alignment: `senderId === currentUserId` → right-aligned brand-tinted; else left-aligned slate.
6. **`MessageComposer.tsx`** — textarea + Send button. Enter sends; Shift+Enter newline. Disabled when no `counterpartId` selected.
7. **`Sidebar.tsx`** — new "Communicate" group above "Setup", with "Messages" entry. Unread badge sourced from `useConversations()` data (sum of unread counts).
8. **`router.tsx`** — `/messages` (no counterpart selected → empty state) and `/messages/:counterpartId` under the existing `RequireAuth + AppShell`.

## 5. Acceptance Verification
| AC | Proof |
|---|---|
| 1 — joined to `tenant:{id}` room on valid JWT connect | `gateway-auth.test.ts → "valid token: next() called and socket.data populated"` + `gateway-integration.test.ts → "valid JWT connects and lands in tenant:{id} room"` (asserts via `io.in('tenant:'+id).fetchSockets()`). Manual: open the app, watch the API log show `chat: connect tenantId=… userId=…`. |
| 2 — invalid JWT → connection refused | `gateway-auth.test.ts → "invalid token: next(Error('UNAUTHORIZED'))"` + `gateway-integration.test.ts → "invalid JWT triggers connect_error within 1s"`. Manual: edit the localStorage token to garbage, refresh, see the toast + bounce to `/login`. |
| 3 — A → B real-time + persisted | `gateway-integration.test.ts → "A sends via HTTP, B receives chat:message:new within 200ms"` + `chat-messages.test.ts → "send happy path persists"`. Manual: open the app in two browsers as different tenant users; A sends → B sees the message instantly + it remains after both refresh. |
| 4 — B offline → message in history on reconnect | `chat-messages.test.ts → "AC4 offline-then-history: A sends while B has no socket; B GET /chat/messages?withUserId=A returns the message"`. Manual: log B out, A sends, B logs back in, opens the conversation → message is there. |

## 6. Definition of Done
**DB:** `messages` table + 3 indexes + 2 FKs migrated; `Message` added to `TENANT_SCOPED_MODELS`; User has `messagesSent` / `messagesReceived` back-relations.
**BE:** Socket.IO server boots alongside Express (one HTTP server, two protocols); auth middleware refuses missing/invalid/platform tokens (AC2); successful connect joins `tenant:{id}` + `user:{id}` rooms (AC1); `POST /chat/messages` persists + emits to both user rooms; `GET /chat/messages` paginated DESC; `GET /chat/conversations` returns counterparts + unread; `POST /chat/messages/:id/read` idempotent recipient-only; chatGateway emit failure logs warn but doesn't fail the request (AC4 stays true via history); ~12 new tests green; existing 361 still green; ESLint + typecheck clean.
**FE:** `/messages` page (split layout) + `/messages/:counterpartId` deep-link; sidebar "Messages" entry with unread badge under a new "Communicate" group; useChatSocket Zustand singleton bound to the auth lifecycle (connect on login, disconnect on logout); composer (Enter sends, Shift+Enter newline, auto-grow textarea); thread (auto-scroll to bottom unless user scrolled up; right-aligned own / left-aligned counterpart bubbles); empty state on no conversations; sonner errors on send failure; web typecheck clean.
**Ship:** Postman EPIC 12 folder with 4 entries · README updated with one paragraph "Chat (Socket.IO)" mentioning the auth-handshake shape · PR linked to Jira `12.1` + `12.2`.

## 7. Notes / Decisions
- **Two stories, one PR.** Same reasoning as 11.1+11.2+11.3: gateway alone has no observable behavior; DMs alone can't be real-time without the gateway. The story's own description states the bundle explicitly.
- **`socket.io` over native `ws`.** Pays for itself on rooms (`tenant:` + `user:` fan-out is one line) + automatic reconnect with exponential backoff on the client + transport fallback. ~50KB client bundle cost is fine for an SPA already shipping 200KB+.
- **JWT in `auth` payload, not query string.** Tokens in URLs leak into proxy logs, browser history, and (worse) service-worker caches. The handshake `auth` field travels as part of the WS upgrade payload — never in the URL.
- **HTTP for send, WS for receive.** Slack / Linear / HubSpot pattern. WS is push-only on this channel; the client has no `socket.emit('chat:send', ...)` handler. Reasoning: HTTP request/response semantics are well-understood, validation + auth refresh + envelope unwrap go through the same axios interceptor as everything else, and the WS connection dropping mid-send doesn't lose the message.
- **DMs only — no Conversation table.** Group chats need `ChatRoom` + `ChatRoomMember` + a routing model that doesn't hard-code 2 participants. Adding it now means writing schema + service code we'd revisit when groups actually arrive. `recipientId NOT NULL` is the deliberate marker — when groups land, we add `chatRoomId String?` and migrate. Until then `(senderId, recipientId)` is the conversation key.
- **Append-only messages.** No `editedAt` / `deletedAt` on the row. Edit/delete is an explicit follow-up story; until then UX matches Slack-Free / Linear-style behavior — users can re-send to correct.
- **Direct intra-process emit, NOT via the event bus.** A `chat.message.created` event → ChatBroadcaster consumer → Socket.IO emit would add the EventOutboxPoller's 2s polling delay to every message — kills real-time. Direct `io.to('user:'+id).emit(...)` after the INSERT commits is the right shape for chat. The bus stays right for cross-service / async fan-out (audit, analytics).
- **Single-process this story; Redis adapter when we scale.** With one API process, `io.to('user:'+id).emit()` reaches every socket because they all live in the same Server instance. With multiple processes, an emit from process A doesn't reach sockets on process B unless a pub/sub adapter forwards it. `@socket.io/redis-adapter` handles that — `io.adapter(createAdapter(redisClient))`. One line added at boot when we move to multi-replica. Documented; not added now.
- **Both user rooms (sender + recipient) get the emit.** Sender's other tabs / devices need to update too (laptop sent → phone shows the sent message instantly). The "echo to self" pattern is standard.
- **Gateway emit failure does NOT fail the HTTP request.** Catching the emit error means the message is persisted even if the gateway is uninitialized (test mode) or the recipient has no sockets — recipient sees it on next history fetch. AC4 holds without any per-user message buffer.
- **`recipientId NOT NULL` keeps the schema honest about DM-only.** When groups land we add `chatRoomId String?`; the migration makes `recipientId` nullable + adds the new column + a CHECK constraint that exactly one of (`recipientId`, `chatRoomId`) is non-null. Today, the constraint is implicit (the column is required).
- **Cross-tenant safety — explicit recipient-tenant check.** `User` is NOT in `TENANT_SCOPED_MODELS` (login is cross-tenant), so the Prisma extension won't auto-filter the recipient lookup. The service does it explicitly: `findFirst({ where: { id: recipientId, tenantId: ctx.tenantId } })`. A user trying to DM someone in another tenant gets a 404 — same shape as any cross-tenant attempt.
- **No notification fan-out for DMs this story.** A natural follow-up is "if recipient has no active socket, write a Notification row so the bell badges". Out of scope here — the bell is for system events (invoice paid, etc.); chat has its own unread surface in the sidebar. Bridging them is a UX decision that benefits from product input.
- **Body cap 4000 chars + `VarChar(4000)`.** Plenty for chat; protects against accidental megabyte-paste DOS. Server rejects 422; UI shows the count + disables Send when over.
- **Tenant-context propagation hook for future socket handlers.** When we add WS-side handlers (typing indicator, read receipt push), each handler must wrap its body in `tenantContext.run({...socket.data}, async () => { ... })` so the Prisma extension's auto-filter works. THIS story has no such handlers; the only DB writes happen via the HTTP `/chat/messages` route which already has the ALS scope. Hook's documented in the gateway file's header comment.
- **`io.close()` BEFORE `server.close()` on shutdown.** Socket.IO needs to send disconnect frames to connected clients; if the underlying HTTP server closes first, those frames never make it and clients see ECONNRESET (looks like a bug to ops). Order matters.
- **Tests use a real Socket.IO server on a random port** (not a stub). Stubbing Socket.IO would mean reimplementing rooms + middleware; the integration tests run in <1s each because socket.io is in-process — no container, no Redis, no broker needed.
- **Why no per-user "online presence" yet.** Adding presence means every connect/disconnect emits to the tenant room ("X is online") + the FE renders dots. Useful but big in scope (debouncing, multi-tab dedupe, persistence across reconnects). Separate story.
