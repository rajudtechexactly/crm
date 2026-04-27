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

/**
 * Story 12.4 — read receipts.
 *
 * Three things to prove:
 *   - markRead populates my member's lastReadAt (carried over from 12.3 in
 *     spirit; reframed under this story as the receipt foundation).
 *   - GET /chat/conversations returns members[].lastReadAt so the FE can
 *     render initial "Seen" state without an extra round-trip.
 *   - markRead emits chat:conversation:read to the room (verified via a
 *     real Socket.IO server + a second connected client).
 */

const app = createApp();

let httpServer: HttpServer;
let baseUrl: string;

beforeEach(async () => {
  _resetGatewayForTest();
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
});

async function seedTwoUsers() {
  const db = rawPrisma();
  const created = await db.$transaction((tx) =>
    createWithOwner(tx, {
      orgName: "Acme",
      email: `a-${Date.now()}-${Math.random()}@example.com`,
      password: "Aa1bcdefghij",
    }),
  );
  await db.user.update({
    where: { id: created.userId },
    data: { isVerified: true, role: "OWNER" },
  });
  const bUser = await db.user.create({
    data: {
      tenantId: created.tenantId,
      email: `b-${Date.now()}-${Math.random()}@example.com`,
      passwordHash: "x",
      role: "MEMBER",
      isVerified: true,
    },
  });
  return {
    aId: created.userId,
    aToken: signAccess({
      sub: created.userId,
      tenantId: created.tenantId,
      role: "OWNER",
    }),
    bId: bUser.id,
    bToken: signAccess({
      sub: bUser.id,
      tenantId: created.tenantId,
      role: "MEMBER",
    }),
  };
}

async function startDirect(token: string, otherUserId: string) {
  const res = await request(app)
    .post("/chat/conversations")
    .set("Authorization", `Bearer ${token}`)
    .send({ type: "DIRECT", otherUserId });
  return res.body.data.id as string;
}

function connect(token: string): ClientSocket {
  return ioClient(baseUrl, {
    auth: { token },
    transports: ["websocket"],
    reconnection: false,
    timeout: 3000,
  });
}

describe("Story 12.4 — read receipts", () => {
  it("POST /read populates my member.lastReadAt", async () => {
    const { aToken, bId, bToken } = await seedTwoUsers();
    const convoId = await startDirect(aToken, bId);
    await request(app)
      .post(`/chat/conversations/${convoId}/messages`)
      .set("Authorization", `Bearer ${aToken}`)
      .send({ body: "ping" });

    const r = await request(app)
      .post(`/chat/conversations/${convoId}/read`)
      .set("Authorization", `Bearer ${bToken}`);
    expect(r.status).toBe(204);

    const member = await rawPrisma().conversationMember.findFirst({
      where: { conversationId: convoId, userId: bId },
    });
    expect(member!.lastReadAt).not.toBeNull();
  });

  it("GET /conversations returns members[].lastReadAt for each member", async () => {
    const { aToken, bId, bToken } = await seedTwoUsers();
    const convoId = await startDirect(aToken, bId);
    await request(app)
      .post(`/chat/conversations/${convoId}/messages`)
      .set("Authorization", `Bearer ${aToken}`)
      .send({ body: "hi" });
    await request(app)
      .post(`/chat/conversations/${convoId}/read`)
      .set("Authorization", `Bearer ${bToken}`);

    const list = await request(app)
      .get("/chat/conversations")
      .set("Authorization", `Bearer ${aToken}`);
    expect(list.status).toBe(200);
    const convo = list.body.data[0]!;
    const bMember = convo.members.find(
      (m: { userId: string }) => m.userId === bId,
    );
    expect(bMember.lastReadAt).toBeTypeOf("string");
    // A never read; A's lastReadAt is null on the same response.
    const aMember = convo.members.find(
      (m: { userId: string }) => m.userId !== bId,
    );
    expect(aMember.lastReadAt).toBeNull();
  });

  it("AC1 — markRead broadcasts chat:conversation:read to the conversation room", async () => {
    const { aToken, bId, bToken } = await seedTwoUsers();
    const convoId = await startDirect(aToken, bId);
    await request(app)
      .post(`/chat/conversations/${convoId}/messages`)
      .set("Authorization", `Bearer ${aToken}`)
      .send({ body: "look at me" });

    // A connects to listen for the read receipt.
    const clientA = connect(aToken);
    await new Promise<void>((resolve, reject) => {
      clientA.on("connect", resolve);
      clientA.on("connect_error", reject);
    });

    const received = new Promise<{
      conversationId: string;
      userId: string;
      readAt: string;
    }>((resolve, reject) => {
      clientA.on("chat:conversation:read", resolve);
      setTimeout(
        () => reject(new Error("no chat:conversation:read within 1s")),
        1500,
      );
    });

    // B reads → server emits to the convo room.
    await request(app)
      .post(`/chat/conversations/${convoId}/read`)
      .set("Authorization", `Bearer ${bToken}`);

    const evt = await received;
    expect(evt.conversationId).toBe(convoId);
    expect(evt.userId).toBe(bId);
    expect(typeof evt.readAt).toBe("string");

    clientA.disconnect();
  });
});
