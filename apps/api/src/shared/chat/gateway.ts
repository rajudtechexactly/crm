import type { Server as HttpServer } from "node:http";
import { Server, type Socket } from "socket.io";
import { z } from "zod";
import { config } from "../config.js";
import { logger } from "../logger.js";
import { verifyAccess } from "../jwt.js";
import { rawPrisma } from "../db-escape.js";

// Story 12.4 — payload validator for client-emitted chat:typing events.
const typingPayloadSchema = z.object({
  conversationId: z.string().uuid(),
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
  // Stash on socket.data — TypeScript-friendly via the SocketAuthData shape.
  (socket.data as SocketAuthData).userId = payload.sub;
  (socket.data as SocketAuthData).tenantId = payload.tenantId;
  (socket.data as SocketAuthData).role = payload.role;
  next();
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

    // Story 12.4 — first client-to-server WS event in this codebase.
    // Inline Zod parse + membership check + cached display-name lookup +
    // broadcast to room (excluding sender). When a third such handler
    // arrives, refactor into an onAuthedSocketEvent helper; one handler
    // doesn't justify the abstraction yet.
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

    socket.on("disconnect", (reason) => {
      logger.info(
        { socketId: socket.id, userId, tenantId, reason },
        "chat: socket disconnected",
      );
    });
  });

  _io = io;
  return io;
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
