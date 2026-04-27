import { describe, it, expect, vi } from "vitest";
import type { Socket } from "socket.io";
import { gatewayAuthMiddleware } from "./gateway.js";
import { signAccess, signAdminAccess } from "../jwt.js";

/**
 * Story 12.1+12.2 — pure unit tests on the auth middleware. We don't spin
 * up a Socket.IO server here; the middleware is a function-of-(socket,
 * next), so a fake socket + spy on next is enough.
 */

function fakeSocket(token: unknown): Socket {
  return {
    handshake: { auth: token === undefined ? {} : { token } },
    data: {} as Record<string, unknown>,
  } as unknown as Socket;
}

describe("gatewayAuthMiddleware — Story 12.1 AC1+AC2", () => {
  it("AC1 — valid tenant token: next() with no error; tenantId/userId stashed on socket.data", () => {
    const token = signAccess({
      sub: "00000000-0000-0000-0000-000000000001",
      tenantId: "00000000-0000-0000-0000-0000000000aa",
      role: "OWNER",
    });
    const socket = fakeSocket(token);
    const next = vi.fn();

    gatewayAuthMiddleware(socket, next);

    expect(next).toHaveBeenCalledTimes(1);
    expect(next.mock.calls[0]![0]).toBeUndefined();
    expect((socket.data as { userId: string }).userId).toBe(
      "00000000-0000-0000-0000-000000000001",
    );
    expect((socket.data as { tenantId: string }).tenantId).toBe(
      "00000000-0000-0000-0000-0000000000aa",
    );
  });

  it("AC2 — missing token → next(Error('UNAUTHORIZED'))", () => {
    const socket = fakeSocket(undefined);
    const next = vi.fn();

    gatewayAuthMiddleware(socket, next);

    expect(next).toHaveBeenCalledTimes(1);
    expect((next.mock.calls[0]![0] as Error).message).toBe("UNAUTHORIZED");
  });

  it("AC2 — garbage token → next(Error('UNAUTHORIZED'))", () => {
    const socket = fakeSocket("not-a-real-jwt");
    const next = vi.fn();

    gatewayAuthMiddleware(socket, next);

    expect((next.mock.calls[0]![0] as Error).message).toBe("UNAUTHORIZED");
  });

  it("AC2 — platform admin token → next(Error('FORBIDDEN_ACTOR'))", () => {
    const token = signAdminAccess("00000000-0000-0000-0000-0000000000ee");
    const socket = fakeSocket(token);
    const next = vi.fn();

    gatewayAuthMiddleware(socket, next);

    expect((next.mock.calls[0]![0] as Error).message).toBe("FORBIDDEN_ACTOR");
  });
});
