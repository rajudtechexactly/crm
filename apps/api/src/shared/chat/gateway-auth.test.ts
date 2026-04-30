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
  it("AC1 — valid tenant token: next() with no error; tenantId/userId stashed on socket.data", async () => {
    // Story 15.1 — middleware now does a DB lookup to gate on deletedAt.
    // Seed a real user row so the lookup returns a non-deleted member;
    // otherwise the middleware would (correctly) reject with USER_DEACTIVATED.
    const { rawPrisma } = await import("../db-escape.js");
    const { createWithOwner } = await import("../../modules/tenants/repo.js");
    const seeded = await rawPrisma().$transaction((tx) =>
      createWithOwner(tx, {
        orgName: "GatewayAuthTest",
        email: `gateway-${Date.now()}-${Math.random()}@x.test`,
        password: "Aa1bcdefghij",
      }),
    );

    const token = signAccess({
      sub: seeded.userId,
      tenantId: seeded.tenantId,
      role: "OWNER",
    });
    const socket = fakeSocket(token);
    const next = vi.fn();

    gatewayAuthMiddleware(socket, next);
    // The middleware kicks off a DB lookup; poll until next fires (max 2s).
    const deadline = Date.now() + 2_000;
    while (next.mock.calls.length === 0 && Date.now() < deadline) {
      await new Promise((r) => setTimeout(r, 20));
    }

    expect(next).toHaveBeenCalledTimes(1);
    expect(next.mock.calls[0]![0]).toBeUndefined();
    expect((socket.data as { userId: string }).userId).toBe(seeded.userId);
    expect((socket.data as { tenantId: string }).tenantId).toBe(seeded.tenantId);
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
