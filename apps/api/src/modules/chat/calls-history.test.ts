import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createServer, type Server as HttpServer } from "node:http";
import { type AddressInfo } from "node:net";
import { io as ioClient, type Socket as ClientSocket } from "socket.io-client";
import request from "supertest";
import { createApp } from "../../app.js";
import { rawPrisma } from "../../shared/db-escape.js";
import { createWithOwner } from "../tenants/repo.js";
import { signAccess } from "../../shared/jwt.js";
import {
  _resetGatewayForTest,
  closeGateway,
  initGateway,
} from "../../shared/chat/gateway.js";
import { _resetCallsForTest } from "../../shared/chat/calls.js";

/**
 * Story 12.7 — call history REST. The history rows are written by the
 * gateway during a real call lifecycle, so these tests start a call via
 * the WS, end it, and then read the REST list.
 */

const app = createApp();
let httpServer: HttpServer;
let baseUrl: string;

beforeEach(async () => {
  _resetGatewayForTest();
  _resetCallsForTest();
  httpServer = createServer(app);
  initGateway(httpServer);
  await new Promise<void>((resolve) => {
    httpServer.listen(0, () => {
      baseUrl = `http://127.0.0.1:${(httpServer.address() as AddressInfo).port}`;
      resolve();
    });
  });
});

afterEach(async () => {
  await closeGateway();
  await new Promise<void>((resolve) => httpServer.close(() => resolve()));
  _resetGatewayForTest();
  _resetCallsForTest();
});

async function seedOwner(name = "Alice") {
  const created = await rawPrisma().$transaction((tx) =>
    createWithOwner(tx, {
      orgName: "Acme",
      email: `o-${Date.now()}-${Math.random()}@example.com`,
      password: "Aa1bcdefghij",
    }),
  );
  await rawPrisma().user.update({
    where: { id: created.userId },
    data: { isVerified: true, role: "OWNER", name },
  });
  return {
    userId: created.userId,
    tenantId: created.tenantId,
    token: signAccess({
      sub: created.userId,
      tenantId: created.tenantId,
      role: "OWNER",
    }),
  };
}
async function seedMember(tenantId: string, name: string) {
  const u = await rawPrisma().user.create({
    data: {
      tenantId,
      email: `${name.toLowerCase()}-${Date.now()}-${Math.random()}@example.com`,
      passwordHash: "x",
      role: "MEMBER",
      isVerified: true,
      name,
    },
  });
  return {
    userId: u.id,
    name,
    token: signAccess({ sub: u.id, tenantId, role: "MEMBER" }),
  };
}

function connect(token: string): ClientSocket {
  return ioClient(baseUrl, {
    auth: { token },
    transports: ["websocket"],
    reconnection: false,
    timeout: 3000,
  });
}
async function waitConnected(c: ClientSocket): Promise<void> {
  await new Promise<void>((resolve, reject) => {
    c.on("connect", resolve);
    c.on("connect_error", reject);
  });
}
function once<T = unknown>(c: ClientSocket, event: string, ms = 1500): Promise<T> {
  return new Promise((resolve, reject) => {
    c.once(event, (p: T) => resolve(p));
    setTimeout(() => reject(new Error(`timeout: ${event}`)), ms);
  });
}

async function createDirectConvo(token: string, otherUserId: string) {
  const r = await request(app)
    .post("/chat/conversations")
    .set("Authorization", `Bearer ${token}`)
    .send({ type: "DIRECT", otherUserId });
  return r.body.data.id as string;
}

describe("Story 12.7 — call history REST", () => {
  it("after start + accept → GET /chat/conversations/:id/calls returns one row with both participants and endedAt: null", async () => {
    const a = await seedOwner("Alice");
    const b = await seedMember(a.tenantId, "Bob");
    const convoId = await createDirectConvo(a.token, b.userId);

    const clientA = connect(a.token);
    const clientB = connect(b.token);
    await Promise.all([waitConnected(clientA), waitConnected(clientB)]);

    const bIncoming = once<{ callId: string }>(clientB, "call:incoming");
    clientA.emit("call:invite", { conversationId: convoId, mode: "VIDEO" });
    const inv = await bIncoming;
    clientB.emit("call:accept", { callId: inv.callId });
    // Give the fire-and-forget persistence a moment to flush.
    await new Promise((r) => setTimeout(r, 300));

    const res = await request(app)
      .get(`/chat/conversations/${convoId}/calls`)
      .set("Authorization", `Bearer ${a.token}`);
    expect(res.status).toBe(200);
    expect(res.body.data).toHaveLength(1);
    const row = res.body.data[0];
    expect(row.id).toBe(inv.callId);
    expect(row.mode).toBe("VIDEO");
    expect(row.endedAt).toBeNull();
    expect(row.participants).toHaveLength(2);
    const ids = row.participants.map((p: { userId: string }) => p.userId).sort();
    expect(ids).toEqual([a.userId, b.userId].sort());

    clientA.disconnect();
    clientB.disconnect();
  });

  it("after cancel → endedAt populated", async () => {
    const a = await seedOwner("Alice");
    const b = await seedMember(a.tenantId, "Bob");
    const convoId = await createDirectConvo(a.token, b.userId);

    const clientA = connect(a.token);
    const clientB = connect(b.token);
    await Promise.all([waitConnected(clientA), waitConnected(clientB)]);

    const bIncoming = once<{ callId: string }>(clientB, "call:incoming");
    clientA.emit("call:invite", { conversationId: convoId, mode: "AUDIO" });
    const inv = await bIncoming;
    clientA.emit("call:cancel", { callId: inv.callId });
    await new Promise((r) => setTimeout(r, 300));

    const res = await request(app)
      .get(`/chat/conversations/${convoId}/calls`)
      .set("Authorization", `Bearer ${a.token}`);
    expect(res.status).toBe(200);
    const row = res.body.data[0];
    expect(row.id).toBe(inv.callId);
    expect(row.endedAt).not.toBeNull();
    expect(row.endedReason).toBe("INITIATOR_LEFT");
    expect(row.durationMs).toBeGreaterThanOrEqual(0);

    clientA.disconnect();
    clientB.disconnect();
  });

  it("non-member of the conversation → 404", async () => {
    const a = await seedOwner("Alice");
    const b = await seedMember(a.tenantId, "Bob");
    const c = await seedMember(a.tenantId, "Carol");
    const convoId = await createDirectConvo(a.token, b.userId);

    const res = await request(app)
      .get(`/chat/conversations/${convoId}/calls`)
      .set("Authorization", `Bearer ${c.token}`);
    expect(res.status).toBe(404);
  });
});
