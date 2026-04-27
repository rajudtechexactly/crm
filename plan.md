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

**Jira ID:** `12.3` · **Epic:** Chat System (Phase 3) · **Priority / Points:** `P1 | 8` (effective ~2 SP — most of this is already shipped; see §2)
**Title:** Group Channels — create channels (e.g., #sales) with members; broadcast messages
**Description:** Create channels (e.g., `#sales`) with members; broadcast messages.
**Acceptance Criteria:**
- AC1 — Given a channel with 5 members, When a user posts, Then all 5 receive the message.
- AC2 — Given a non-member, When attempting to post, Then 403 is returned.

---

## 2. Context Check
- **Most of this story is already shipped.** Yesterday's Conversation-as-primitive refactor (the "make this conversation for group for better scalability" change that landed alongside Story 12.1+12.2) introduced `ConversationType.GROUP` + `Conversation` + `ConversationMember` + per-conversation Socket.IO rooms. That refactor delivers exactly what AC1 asks for: a group conversation with N members, one HTTP send, broadcast via the `conversation:{id}` room to every member's sockets in real time. AC2 is partially delivered — non-members already can't post, they just get **404** (not 403). So this story is two narrow deltas, not a fresh build.
- **AC1 verification — already passing.** `gateway-integration.test.ts → "group send reaches all 3 members in real time with one emit"` proves a 3-member group; the test trivially generalizes to 5. `chat-groups.test.ts → "everyone in the group can see the same thread"` covers the persistence half. **No code change needed for AC1.**
- **AC2 — flip the non-member status code from 404 → 403.** Today's behavior in `service.ts::loadConversationOrThrow` returns 404 when the caller isn't a member. The story explicitly names 403. Two ways to read this:
  - **Take the spec literally** — flip to 403. Pro: matches the AC verbatim. Con: leaks existence (a 403 confirms "this conversation exists, you just can't see it"; 404 doesn't reveal whether the id is real).
  - **Keep 404 for security** — argue the AC's "403" is intent-shorthand for "rejected", and our 404 satisfies the *spirit* (non-member is rejected) while being more defensive about enumeration.
  - **Going with: 403 specifically for the SEND endpoint, 404 everywhere else.** The send path is the one the AC names; flipping it tells callers "this id is real, you're not a member" which they already know if they have the id (they got it from the FE somehow). The READ paths stay 404 to keep enumeration costly. Two-byte status code change in the service; one line in `chat-messages.test.ts` adjusts the assertion. Documented in §7.
- **Channel-flavor UX polish — `#` prefix on titles and an optional Channels tab.** Cosmetic but cheap and matches the "#sales" example in the story description. Two small FE additions:
  - `ChatConversation.title` for `GROUP` rendered as `#engineering` (lowercase + `#` prefix) anywhere we display the title — sidebar, conversation header, conversation list, dialog confirmation. The DB stores the human-typed name unchanged; the prefix is presentation-only, computed in the FE.
  - The conversation list groups already render with the `Users` icon and emerald accent (vs DM brand-tinted with initials) — that's enough visual separation that a separate "Channels" tab adds clutter without a real win. **Skipping the tab.** If users complain, easy to add later.
- **No schema changes.** `Conversation.name` already exists with `VARCHAR(100)`, which is plenty for any channel name we'd allow. We don't need a `slug` column for routing — we route by id, and the FE shows the name for humans.
- **No new endpoints.** All four channel operations the story implies — create, post, list, list members — are already wired:
  - Create: `POST /chat/conversations { type: "GROUP", name, memberIds }`.
  - Post: `POST /chat/conversations/:id/messages`.
  - List my channels: `GET /chat/conversations` (returns DMs + groups; FE filters if a Channels-only view is added).
  - Members: returned inside each `ChatConversation.members` array on list/get.
- **What about access control beyond membership?** Today: anyone in a group can post; only the creator can remove other members; anyone can leave. The story doesn't ask for moderation tiers (admins, mute, kick-without-leave), so we don't add them. Future story.
- **Out of scope:**
  - **Public / discoverable channels** ("anyone in the tenant can join #general"). Today every group is invite-only. Public channels need a `visibility` enum + a `GET /chat/conversations/discoverable` endpoint + a join action. Separate story.
  - **Channel descriptions / topics / pinned messages.** Future story.
  - **Channel slug / vanity URL** (`/messages/c/sales`). We route by uuid; matching by slug needs uniqueness + reservation + collision handling. Future story.
  - **Channel-only roles** (admin/owner inside a group, vs the tenant role). Out of scope.
  - **Convert DM → group** (add a third member to a 2-person DM). Out of scope; today the user creates a fresh group with the third person + posts a "carrying conversation over from" message manually if they want.
  - **Channel notifications preferences** ("mute this channel"). Future — would slot into the Story 9.5 NotificationPreference table by adding per-conversation rows.

## 3. Files to Touch
| Layer | Path |
|---|---|
| API (modify) | `apps/api/src/modules/chat/service.ts` (`send` throws 403 specifically when caller isn't a member; other read paths keep 404 via `loadConversationOrThrow`) |
| API tests (modify) | `apps/api/src/modules/chat/chat-messages.test.ts` (the existing "non-member → 404" assertion on `POST /chat/conversations/:id/messages` flips to 403; rename the test) |
| API tests (new) | `apps/api/src/modules/chat/chat-channels.test.ts` (~3 cases: 5-member channel broadcast verifies AC1 cleanly; non-member POST → 403 verifies AC2; channel name with leading `#` round-trips through create+list unchanged) |
| FE (modify) | `apps/web/src/features/chat/components/ConversationList.tsx` (`#` prefix on group titles in the row) · `apps/web/src/features/chat/pages/MessagesPage.tsx` (`#` prefix in the conversation header for groups) · `apps/web/src/features/chat/components/CreateConversationDialog.tsx` (placeholder updated to suggest channel-style names: `sales`, `engineering`, `#general`) |
| FE (new — small util) | `apps/web/src/features/chat/utils/displayTitle.ts` (`displayConversationTitle(c)` — applies the `#` prefix iff GROUP; one-line helper used in the three render sites above) |
| Postman | EPIC 12 — update the "Create a group conversation" example body to use `name: "sales"` (no extra entries) |

## 4. Implementation Steps

**BE — service tweak:**
1. **`modules/chat/service.ts::send`** — replace the implicit 404 path with an explicit membership check that throws 403:
   ```ts
   export async function send(ctx, conversationId, input): Promise<...> {
     // Story 12.3 AC2 — non-member post returns 403, not 404. Other read
     // paths keep 404 to avoid leaking conversation existence; send is
     // explicitly named in the AC and the caller already has the id.
     const isMember = await prisma().conversation.findFirst({
       where: { id: conversationId, members: { some: { userId: ctx.userId } } },
       select: { id: true },
     });
     if (!isMember) throw Errors.forbidden("Not a member of this conversation");
     // ... rest unchanged (insert message + bump updatedAt + return)
   }
   ```
   Drop the `loadConversationOrThrow(ctx, conversationId)` call from the top of `send` since we just did the same check; everything else (the tx, the membership-row read for fan-out) stays.
2. **No other service changes.** `listMessages`, `markRead`, `addMember`, `removeMember` keep their 404-on-non-member behavior — those are read-side / management paths where enumeration leakage matters more than spec-literal 403.

**Tests:**
1. **`chat-messages.test.ts`** — rename `"non-member → 404 (can't send into someone else's convo)"` to `"AC2 — non-member post → 403"` and flip the expectation from 404 to 403.
2. **`chat-channels.test.ts` (new):**
   - **AC1**: seed a group with 5 members (creator + 4 others); creator posts; assert via `findMany messages WHERE conversationId` that exactly one message exists, every member's `GET /chat/conversations/:id/messages` returns it, and the controller's emit went to the conversation room (asserted via the gateway integration shape — leaving real-time WS verification to `gateway-integration.test.ts`).
   - **AC2** (defense in depth, in addition to the rename above): same fixture, a 6th-user-in-same-tenant who is NOT a member → `POST /chat/conversations/:id/messages` → 403; cross-tenant outsider → still 404 (no convo found in their scope).
   - **Channel-name-with-#-prefix round-trip**: `POST /chat/conversations { type:"GROUP", name:"#sales" }` → `GET /chat/conversations` returns title "#sales" (the leading `#` is preserved verbatim — server doesn't strip).

**FE:**
1. **`utils/displayTitle.ts`** (new):
   ```ts
   export function displayConversationTitle(c: { type: ConversationType; title: string }): string {
     if (c.type !== "GROUP") return c.title;
     const trimmed = c.title.trim();
     return trimmed.startsWith("#") ? trimmed : `#${trimmed}`;
   }
   ```
   Idempotent — if the user typed `#general`, we don't end up with `##general`.
2. **`ConversationList.tsx`** — replace the row's `{conv.title}` render with `{displayConversationTitle(conv)}`.
3. **`MessagesPage.tsx`** — same swap in the conversation header for the active convo's title.
4. **`CreateConversationDialog.tsx`** — update the group-name input placeholder to `sales, engineering, #general` so the convention is visible at the create site.

## 5. Acceptance Verification
| AC | Proof |
|---|---|
| 1 — 5-member channel: post reaches all 5 | `chat-channels.test.ts → "AC1 — 5-member channel broadcast"` (HTTP-side: every member's history fetch returns the one message). Real-time fan-out is already covered by `gateway-integration.test.ts → "group send reaches all 3 members in real time with one emit"` — the room-based fan-out is N-agnostic, so 5 is the same code path as 3. Manual: open 5 browser tabs as 5 users in the same tenant; create a channel naming all 5; send → every tab gets the message live. |
| 2 — non-member post → 403 | `chat-channels.test.ts → "AC2 — non-member post returns 403"` + the renamed `chat-messages.test.ts` case. Manual: log in as a tenant teammate who isn't in `#sales`; try to POST a message via Postman with a known channel id → 403. |

## 6. Definition of Done
**BE:** `service.ts::send` throws 403 (was: 404 via `loadConversationOrThrow`) when caller isn't a member; other paths' 404 behavior unchanged; ~3 new tests + 1 renamed/flipped existing test green; existing 396 tests still green; ESLint + typecheck clean.
**FE:** `displayConversationTitle()` helper applied at the three render sites (sidebar conversation list isn't touched — sidebar shows "Messages" with the unread sum, not a per-convo label); `#` prefix appears on group titles in the conversation list + active-convo header; create dialog placeholder hints the channel-name convention; web typecheck clean.
**Ship:** Postman `Create a group conversation` example uses `name: "sales"`; PR linked to Jira `12.3` with a note in the description that most of the substance landed yesterday in the Conversation-as-primitive refactor.

## 7. Notes / Decisions
- **Most of the story landed yesterday.** The Conversation-as-primitive refactor (driven by your "make this conversation for group for better scalability" request alongside Story 12.1+12.2) delivered the substance: GROUP conversation type, multi-member rooms, one-emit-fans-out-to-all-members, idempotent member adds, non-creator can't kick others, member can leave themselves. This Story 12.3 PR is the explicit AC alignment + light channel-flavored UX polish on top.
- **403 for send, 404 elsewhere — deliberate asymmetry.** AC2 names 403; the security-default in this codebase is 404 for unauthorized access (enumeration defense). Splitting the behavior — send returns 403 (matches the AC verbatim), reads/management still return 404 — keeps the AC honest without tearing down the broader pattern. If a future security review wants strict consistency, flip to all-404 and update the AC; the change is one-line.
- **Channel naming is presentation-only.** `Conversation.name` stores the user-typed string verbatim; the FE prefixes `#` if absent. We deliberately don't enforce a slug pattern (no `[a-z0-9-]+` regex, no uniqueness check) because (a) Slack/Discord don't enforce uniqueness either at the channel-name level (channels with duplicate names exist all the time), (b) it'd cause friction in early use ("name taken — try again"), (c) channels are uniquely identified by uuid, not name.
- **Skipped: separate "Channels" tab in the sidebar.** The conversation list already renders groups with the `Users` icon + emerald accent vs DMs' brand initials — that's enough visual separation. Adding a tab adds clutter without a clear win at our current cardinality (B2B SMBs typically have <20 channels). Easy to add later if it lands as a real complaint.
- **Skipped: convert DM → group.** "Add a third person to this DM" reads simple but is messy: today's DM has a fixed 2-member shape that the FE relies on (DM title is "the other person", group title is the explicit name); converting in-place would break that contract. Cleaner UX is "create a new group with these three" — which the user can already do.
- **No new endpoints needed.** Every operation the story implies maps to an existing route from the Conversation refactor. Adding endpoints just to bear the "channel" name in their URL would be cosmetic surgery.
- **Public / discoverable channels are explicitly future.** Today every group is invite-only — you're added by the creator or someone with permission to add. A "public channels" tier needs a `visibility` enum + a discovery endpoint + a join action + clarification of who-can-join (anyone in tenant? anyone in role X?). All real product decisions, not coding decisions; pull them into a focused later story.
- **Notification preferences for channels are out of scope.** Story 9.5 introduced `NotificationPreference` per-event. A "mute this channel" feature would slot in by adding per-(user, conversationId) rows there. Worth doing once we feel the noise; not before.
