import type { Server as HttpServer } from "node:http";
import { Server, type Socket } from "socket.io";
import { z } from "zod";
import { config } from "../config.js";
import { logger } from "../logger.js";
import { verifyAccess } from "../jwt.js";
import { rawPrisma } from "../db-escape.js";
import {
  addParticipant,
  createCall,
  endCall,
  getCall,
  getCallIdsForUser,
  isParticipant,
  notifiableUserIds,
  removeParticipant,
  rosterSnapshot,
  startCallsGc,
} from "./calls.js";
import {
  persistCallEnded,
  persistCallStarted,
  persistParticipantJoined,
  persistParticipantLeft,
} from "./calls-history.js";

// Story 12.4 — payload validator for client-emitted chat:typing events.
const typingPayloadSchema = z.object({
  conversationId: z.string().uuid(),
});

// ─── Story 12.6 — Call signaling payload validators ───────────────────────

const callInviteSchema = z.object({
  conversationId: z.string().uuid(),
  mode: z.enum(["AUDIO", "VIDEO"]),
});
const callIdOnlySchema = z.object({
  callId: z.string().uuid(),
});
const callRejectSchema = z.object({
  callId: z.string().uuid(),
  reason: z
    .enum(["DECLINED", "TIMEOUT"])
    .optional(),
});
// SDP / ICE payloads are opaque to the server — we relay them verbatim.
// Validate only the routing envelope.
const callRelayEnvelopeSchema = z.object({
  callId: z.string().uuid(),
  toUserId: z.string().uuid(),
});
const callStateSchema = z.object({
  callId: z.string().uuid(),
  audio: z.boolean(),
  video: z.boolean(),
  // Story 12.7 — optional flags propagated through the same broadcast.
  screenSharing: z.boolean().optional(),
  recording: z.boolean().optional(),
});

/**
 * Story 12.1+12.2+12.3 — Socket.IO gateway with per-tenant, per-user, AND
 * per-conversation rooms (Story 12.3 added the last one to support groups
 * without a per-user fan-out loop).
 *
 * Auth handshake: JWT in `socket.handshake.auth.token` (NOT in the query
 * string — query-string tokens leak into proxy logs and browser history).
 * The middleware decodes via the same `verifyAccess` the HTTP `requireAuth`
 * uses, so a token that works for /api/* works for the WS too.
 *
 * Refusal cases:
 *  - missing / malformed token       → next(Error('UNAUTHORIZED'))
 *  - jwt.verify throws               → next(Error('UNAUTHORIZED'))
 *  - actor !== 'tenant' (platform)   → next(Error('FORBIDDEN_ACTOR'))
 *
 * On successful connect:
 *  - socket.join('tenant:' + tenantId)        — for tenant-wide broadcasts.
 *  - socket.join('user:' + userId)            — for per-user pushes
 *    (e.g. chat:conversation:added).
 *  - socket.join('conversation:' + convId)    — for every convo I'm a
 *    member of, loaded from DB on connect. Fan-out via room means N members
 *    cost one emit, not N.
 *
 * `emitToConversation(convId, event, payload)` reaches every member's
 * sockets; `emitToUser(userId, ...)` is for "you specifically need to
 * know" pushes (added to a new convo). `joinUserToConversation(userId, id)`
 * pulls every connected socket of that user into the new room without
 * needing a reconnect.
 */

let _io: Server | null = null;

export interface SocketAuthData {
  userId: string;
  tenantId: string;
  role: string;
}

/**
 * Build the auth middleware in isolation so unit tests can call it directly
 * without spinning up a Socket.IO server.
 */
export const gatewayAuthMiddleware = (
  socket: Socket,
  next: (err?: Error) => void,
): void => {
  const raw = (socket.handshake.auth as Record<string, unknown> | undefined)
    ?.token;
  if (typeof raw !== "string" || raw.length === 0) {
    return next(new Error("UNAUTHORIZED"));
  }
  let payload;
  try {
    payload = verifyAccess(raw);
  } catch {
    return next(new Error("UNAUTHORIZED"));
  }
  if (payload.actor !== "tenant") {
    return next(new Error("FORBIDDEN_ACTOR"));
  }
  // Story 15.1 — block soft-deleted users from establishing a socket. The
  // HTTP middleware already does this on every request; mirroring it here
  // ensures a soft-deleted user with a fresh JWT can't keep a chat session
  // alive after removal.
  rawPrisma()
    .user.findUnique({
      where: { id: payload.sub },
      select: { deletedAt: true },
    })
    .then((row) => {
      if (!row || row.deletedAt !== null) {
        return next(new Error("USER_DEACTIVATED"));
      }
      // Stash on socket.data — TypeScript-friendly via the SocketAuthData shape.
      (socket.data as SocketAuthData).userId = payload.sub;
      (socket.data as SocketAuthData).tenantId = payload.tenantId;
      (socket.data as SocketAuthData).role = payload.role;
      next();
    })
    .catch(() => next(new Error("UNAUTHORIZED")));
};

export function initGateway(httpServer: HttpServer): Server {
  if (_io) return _io;
  const io = new Server(httpServer, {
    cors: { origin: config.corsOrigins, credentials: true },
    // Keep both transports — websocket is preferred but polling is the
    // fallback for users behind proxies that block WS upgrades.
    transports: ["websocket", "polling"],
  });

  io.use(gatewayAuthMiddleware);

  io.on("connection", async (socket) => {
    const { userId, tenantId } = socket.data as SocketAuthData;
    void socket.join(`tenant:${tenantId}`);
    void socket.join(`user:${userId}`);

    // Story 12.6 — register call signaling + disconnect handlers
    // synchronously. They use only user-rooms (joined above) so they
    // don't need to wait for the conversation-room membership load
    // below. This guards against clients that emit immediately after
    // `connect`.
    registerCallHandlers(socket, io);
    registerDisconnectHandler(socket, io, userId, tenantId);

    // Story 12.3 — load my conversation memberships and join every
    // conversation room. Membership is on the rawPrisma client (not
    // tenant-scoped) but we filter by userId which is uniquely owned;
    // no cross-tenant risk.
    try {
      const memberships = await rawPrisma().conversationMember.findMany({
        where: { userId },
        select: { conversationId: true },
      });
      for (const m of memberships) {
        void socket.join(`conversation:${m.conversationId}`);
      }
      logger.info(
        {
          socketId: socket.id,
          userId,
          tenantId,
          conversations: memberships.length,
        },
        "chat: socket connected",
      );
    } catch (err) {
      // Don't refuse the connection if membership load fails; user can
      // still receive per-user pushes and refresh later.
      logger.error({ err, userId }, "chat: failed to load memberships on connect");
    }

    // chat:typing is registered AFTER the conversation-room join so the
    // sender's emit-to-room reliably reaches members. Calls don't have
    // this requirement (user-rooms are joined synchronously up-top).
    registerChatHandlers(socket);
  });

  // GC tick to drop stale call records that somehow leaked.
  startCallsGc();

  _io = io;
  return io;
}

// ─── Story 12.4 — chat:typing handler (extracted) ────────────────────────

function registerChatHandlers(socket: Socket): void {
  const { userId } = socket.data as SocketAuthData;
  // Story 12.4 — first client-to-server WS event in this codebase.
  // Inline Zod parse + membership check + cached display-name lookup +
  // broadcast to room (excluding sender).
  socket.on("chat:typing", async (payload: unknown) => {
    const parsed = typingPayloadSchema.safeParse(payload);
    if (!parsed.success) return; // bad payload — silent drop
    const { conversationId } = parsed.data;
    const member = await rawPrisma().conversationMember.findUnique({
      where: { conversationId_userId: { conversationId, userId } },
      select: { userId: true },
    });
    if (!member) {
      logger.warn(
        { userId, conversationId },
        "chat: typing from non-member dropped",
      );
      return;
    }
    // Cache the typer's display name on the socket so we don't hit the
    // DB once per keystroke.
    const data = socket.data as SocketAuthData & { name?: string };
    if (!data.name) {
      const u = await rawPrisma().user.findUnique({
        where: { id: userId },
        select: { name: true, email: true },
      });
      data.name = u?.name ?? u?.email ?? "Someone";
    }
    socket
      .to(`conversation:${conversationId}`)
      .emit("chat:typing:from", {
        conversationId,
        userId,
        name: data.name,
        expiresAt: new Date(Date.now() + 5_000).toISOString(),
      });
  });
}

// ─── Story 12.6 — Disconnect handler with call cleanup ───────────────────

function registerDisconnectHandler(
  socket: Socket,
  io: Server,
  userId: string,
  tenantId: string,
): void {
  socket.on("disconnect", (reason) => {
    // Tear down any calls the user is in. Silent if none.
    const userCallIds = getCallIdsForUser(userId);
    for (const callId of userCallIds) {
      const before = getCall(callId);
      const result = removeParticipant(callId, userId);
      if (!result.state || !before) continue;
      void persistParticipantLeft(callId, userId);
      if (result.ended) {
        void persistCallEnded(callId, "INITIATOR_LEFT");
        // The disconnecting user was the last participant — emit
        // call:ended to anyone else who'd been invited (their incoming
        // modal needs to close).
        for (const uid of notifiableUserIds(before)) {
          if (uid === userId) continue;
          io.to(`user:${uid}`).emit("call:ended", {
            callId,
            reason: "INITIATOR_LEFT",
          });
        }
      } else {
        // Tell remaining participants the user left.
        for (const p of result.state.participants.values()) {
          io.to(`user:${p.userId}`).emit("call:participant-left", {
            callId,
            userId,
          });
        }
      }
    }
    logger.info(
      { socketId: socket.id, userId, tenantId, reason },
      "chat: socket disconnected",
    );
  });
}

// ─── Story 12.6 — Call signaling handlers (extracted for readability) ────

function registerCallHandlers(socket: Socket, io: Server): void {
  const { userId, tenantId } = socket.data as SocketAuthData;

  async function getDisplayName(): Promise<string> {
    const data = socket.data as SocketAuthData & { name?: string };
    if (!data.name) {
      const u = await rawPrisma().user.findUnique({
        where: { id: userId },
        select: { name: true, email: true },
      });
      data.name = u?.name ?? u?.email ?? "Someone";
    }
    return data.name;
  }

  // call:invite — initiator → server. Validates membership, group cap,
  // mints callId, emits call:incoming to other members' user-rooms.
  socket.on("call:invite", async (payload: unknown) => {
    const parsed = callInviteSchema.safeParse(payload);
    if (!parsed.success) return;
    const { conversationId, mode } = parsed.data;
    const convo = await rawPrisma().conversation.findFirst({
      where: { id: conversationId, tenantId },
      select: {
        id: true,
        type: true,
        members: { select: { userId: true } },
      },
    });
    if (!convo) {
      socket.emit("call:rejected", {
        callId: "",
        reason: "NOT_MEMBER",
      });
      return;
    }
    const memberIds = convo.members.map((m) => m.userId);
    if (!memberIds.includes(userId)) {
      socket.emit("call:rejected", { callId: "", reason: "NOT_MEMBER" });
      return;
    }
    // Group cap — mesh limit. DIRECT is always 2 members so it's always fine.
    if (convo.type === "GROUP" && memberIds.length > 4) {
      socket.emit("call:rejected", {
        callId: "",
        reason: "GROUP_TOO_LARGE",
      });
      return;
    }
    const fromName = await getDisplayName();
    const invitedUserIds = memberIds.filter((id) => id !== userId);
    const state = createCall({
      tenantId,
      conversationId,
      conversationType: convo.type,
      mode,
      initiator: { userId, name: fromName, socketId: socket.id },
      invitedUserIds,
    });
    // Story 12.7 — await the initial INSERT so subsequent lifecycle
    // updates (cancel/leave/end) don't race ahead and silently no-op
    // against a missing row. The helper itself catches errors internally.
    await persistCallStarted(state);
    // Echo callId to initiator so its FE knows which call to track.
    socket.emit("call:participants", {
      callId: state.callId,
      participants: rosterSnapshot(state.callId),
    });
    // Ring everyone else.
    for (const inviteeId of invitedUserIds) {
      io.to(`user:${inviteeId}`).emit("call:incoming", {
        callId: state.callId,
        conversationId,
        mode,
        fromUserId: userId,
        fromName,
      });
    }
  });

  // call:accept — invitee → server. Adds participant, broadcasts roster.
  socket.on("call:accept", async (payload: unknown) => {
    const parsed = callIdOnlySchema.safeParse(payload);
    if (!parsed.success) return;
    const { callId } = parsed.data;
    const state = getCall(callId);
    if (!state || state.tenantId !== tenantId) return;
    if (
      !state.invitedUserIds.includes(userId) &&
      state.initiatorUserId !== userId
    ) {
      socket.emit("call:rejected", { callId, reason: "NOT_MEMBER" });
      return;
    }
    const name = await getDisplayName();
    const result = addParticipant(callId, {
      userId,
      name,
      socketId: socket.id,
    });
    if (!result.ok) {
      socket.emit("call:rejected", { callId, reason: result.reason });
      return;
    }
    void persistParticipantJoined(callId, { userId, name });
    const roster = rosterSnapshot(callId);
    for (const p of result.state.participants.values()) {
      io.to(`user:${p.userId}`).emit("call:participants", {
        callId,
        participants: roster,
      });
    }
  });

  // call:reject — invitee declines.
  socket.on("call:reject", (payload: unknown) => {
    const parsed = callRejectSchema.safeParse(payload);
    if (!parsed.success) return;
    const { callId, reason } = parsed.data;
    const state = getCall(callId);
    if (!state || state.tenantId !== tenantId) return;
    if (
      !state.invitedUserIds.includes(userId) &&
      state.initiatorUserId !== userId
    )
      return;
    if (state.conversationType === "DIRECT") {
      // 1:1 reject ends the call.
      const targets = notifiableUserIds(state);
      endCall(callId);
      void persistCallEnded(callId, reason ?? "DECLINED");
      for (const uid of targets) {
        io.to(`user:${uid}`).emit("call:ended", {
          callId,
          reason: reason ?? "DECLINED",
        });
      }
    } else {
      // Group: just inform initiator that this user declined.
      io.to(`user:${state.initiatorUserId}`).emit("call:rejected", {
        callId,
        reason: reason ?? "DECLINED",
        byUserId: userId,
      });
    }
  });

  // call:cancel — initiator ends the call before answer.
  socket.on("call:cancel", (payload: unknown) => {
    const parsed = callIdOnlySchema.safeParse(payload);
    if (!parsed.success) return;
    const { callId } = parsed.data;
    const state = getCall(callId);
    if (!state || state.tenantId !== tenantId) return;
    if (state.initiatorUserId !== userId) return;
    const targets = notifiableUserIds(state);
    endCall(callId);
    void persistCallEnded(callId, "INITIATOR_LEFT");
    for (const uid of targets) {
      io.to(`user:${uid}`).emit("call:ended", { callId });
    }
  });

  // call:leave — explicit hangup mid-call.
  socket.on("call:leave", (payload: unknown) => {
    const parsed = callIdOnlySchema.safeParse(payload);
    if (!parsed.success) return;
    const { callId } = parsed.data;
    const before = getCall(callId);
    if (!before || before.tenantId !== tenantId) return;
    const result = removeParticipant(callId, userId);
    if (!result.state) return;
    void persistParticipantLeft(callId, userId);
    if (result.ended) {
      void persistCallEnded(callId);
      for (const uid of notifiableUserIds(before)) {
        if (uid === userId) continue;
        io.to(`user:${uid}`).emit("call:ended", { callId });
      }
    } else {
      for (const p of result.state.participants.values()) {
        io.to(`user:${p.userId}`).emit("call:participant-left", {
          callId,
          userId,
        });
      }
    }
  });

  // call:offer / call:answer / call:ice — pure SDP/ICE relay between
  // participants. Server validates only the routing envelope; payload bytes
  // are opaque.
  function relayPeerEvent(eventName: string) {
    return (payload: unknown) => {
      const env = callRelayEnvelopeSchema.safeParse(payload);
      if (!env.success) return;
      const { callId, toUserId } = env.data;
      const state = getCall(callId);
      if (!state || state.tenantId !== tenantId) return;
      // Both sender and target must be current participants.
      if (!isParticipant(callId, userId) || !isParticipant(callId, toUserId)) {
        logger.warn(
          { callId, fromUserId: userId, toUserId, eventName },
          "calls: relay dropped — non-participant",
        );
        return;
      }
      // Pass through the original payload + add fromUserId for the receiver.
      io.to(`user:${toUserId}`).emit(eventName, {
        ...(payload as object),
        fromUserId: userId,
      });
    };
  }
  socket.on("call:offer", relayPeerEvent("call:offer"));
  socket.on("call:answer", relayPeerEvent("call:answer"));
  socket.on("call:ice", relayPeerEvent("call:ice"));

  // call:state — broadcast mute / cam-off / screen-share / recording.
  socket.on("call:state", (payload: unknown) => {
    const parsed = callStateSchema.safeParse(payload);
    if (!parsed.success) return;
    const { callId, audio, video, screenSharing, recording } = parsed.data;
    const state = getCall(callId);
    if (!state || state.tenantId !== tenantId) return;
    if (!isParticipant(callId, userId)) return;
    for (const p of state.participants.values()) {
      if (p.userId === userId) continue;
      io.to(`user:${p.userId}`).emit("call:state", {
        callId,
        fromUserId: userId,
        audio,
        video,
        ...(screenSharing !== undefined ? { screenSharing } : {}),
        ...(recording !== undefined ? { recording } : {}),
      });
    }
  });

  // Story 12.7 — recording. Initiator-only. Server gates and broadcasts a
  // call:state with `recording: true/false`; the recording bytes never
  // touch the server (client-side canvas composite).
  function handleRecordingToggle(active: boolean) {
    return (payload: unknown) => {
      const parsed = callIdOnlySchema.safeParse(payload);
      if (!parsed.success) return;
      const { callId } = parsed.data;
      const state = getCall(callId);
      if (!state || state.tenantId !== tenantId) return;
      if (state.initiatorUserId !== userId) {
        logger.warn(
          { callId, fromUserId: userId, active },
          "calls: recording toggle dropped — non-initiator",
        );
        return;
      }
      // Broadcast to ALL participants (including the initiator) so each
      // client UI is in sync.
      for (const p of state.participants.values()) {
        io.to(`user:${p.userId}`).emit("call:state", {
          callId,
          fromUserId: userId,
          // We don't know the initiator's current mic/cam state here;
          // clients merge by `fromUserId` on the existing peer entry.
          // Send neutral defaults so the type matches.
          audio: true,
          video: true,
          recording: active,
        });
      }
    };
  }
  socket.on("call:recording-start", handleRecordingToggle(true));
  socket.on("call:recording-stop", handleRecordingToggle(false));
}

export function chatGateway(): Server {
  if (!_io) throw new Error("chat gateway not initialized");
  return _io;
}

export function emitToUser(
  userId: string,
  event: string,
  payload: unknown,
): void {
  if (!_io) {
    // Tests that exercise HTTP-only paths don't boot the gateway. Surface
    // as a warn so it shows up in real env if mis-wired, but don't throw —
    // the message is already persisted; recipient sees it on history fetch.
    logger.warn({ event, userId }, "chat: emit skipped (gateway uninitialized)");
    return;
  }
  _io.to(`user:${userId}`).emit(event, payload);
}

/**
 * Story 12.3 — emit to every connected socket in the conversation's room.
 * Reaches all members (DM = 2, group = N) in a single broker call.
 */
export function emitToConversation(
  conversationId: string,
  event: string,
  payload: unknown,
): void {
  if (!_io) {
    logger.warn(
      { event, conversationId },
      "chat: emit skipped (gateway uninitialized)",
    );
    return;
  }
  _io.to(`conversation:${conversationId}`).emit(event, payload);
}

/**
 * Story 12.3 — pull every connected socket of a user into a conversation
 * room WITHOUT requiring a reconnect. Used when a member is added to a
 * group: the new member's existing sockets immediately start receiving
 * `chat:message:new` events for that conversation.
 */
export function joinUserToConversation(
  userId: string,
  conversationId: string,
): void {
  if (!_io) {
    logger.warn(
      { userId, conversationId },
      "chat: join skipped (gateway uninitialized)",
    );
    return;
  }
  void _io.in(`user:${userId}`).socketsJoin(`conversation:${conversationId}`);
}

export async function closeGateway(): Promise<void> {
  if (!_io) return;
  await new Promise<void>((resolve) => {
    _io!.close(() => resolve());
  });
  _io = null;
}

/** Test-only — reset the singleton between vitest cases. */
export function _resetGatewayForTest(): void {
  _io = null;
}
