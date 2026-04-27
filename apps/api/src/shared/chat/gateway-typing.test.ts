import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createServer, type Server as HttpServer } from "node:http";
import { type AddressInfo } from "node:net";
import { io as ioClient, type Socket as ClientSocket } from "socket.io-client";
import request from "supertest";
import { createApp } from "../../app.js";
import { rawPrisma } from "../db-escape.js";
import { createWithOwner } from "../../modules/tenants/repo.js";
import { signAccess } from "../jwt.js";
import {
  _resetGatewayForTest,
  closeGateway,
  initGateway,
} from "./gateway.js";

/**
 * Story 12.4 — typing indicators (AC2 < 500ms).
 *
 * Three cases:
 *   - Member emits chat:typing → other member receives chat:typing:from
 *     within 500ms; sender does NOT receive their own event back.
 *   - Non-member emits chat:typing → no broadcast (silent drop + warn log).
 *   - Bad payload (missing conversationId) → silently ignored.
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

async function seedAuthed() {
  const created = await rawPrisma().$transaction((tx) =>
    createWithOwner(tx, {
      orgName: "Acme",
      email: `owner-${Date.now()}-${Math.random()}@example.com`,
      password: "Aa1bcdefghij",
    }),
  );
  await rawPrisma().user.update({
    where: { id: created.userId },
    data: { isVerified: true, role: "OWNER", name: "Alice" },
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

describe("Story 12.4 AC2 — typing indicators", () => {
  it("A emits chat:typing → B receives chat:typing:from < 500ms; A does not receive own event", async () => {
    const a = await seedAuthed();
    const db = rawPrisma();
    const bUser = await db.user.create({
      data: {
        tenantId: a.tenantId,
        email: `b-${Date.now()}-${Math.random()}@example.com`,
        passwordHash: "x",
        role: "MEMBER",
        isVerified: true,
        name: "Bob",
      },
    });
    const bToken = signAccess({
      sub: bUser.id,
      tenantId: a.tenantId,
      role: "MEMBER",
    });

    // Create the convo BEFORE either client connects so the gateway loads
    // the membership and joins each socket to the room on connect.
    const cre = await request(app)
      .post("/chat/conversations")
      .set("Authorization", `Bearer ${a.token}`)
      .send({ type: "DIRECT", otherUserId: bUser.id });
    const convoId = cre.body.data.id as string;

    const clientA = connect(a.token);
    const clientB = connect(bToken);
    await Promise.all([waitConnected(clientA), waitConnected(clientB)]);

    let aGotOwnTyping = false;
    clientA.on("chat:typing:from", () => {
      aGotOwnTyping = true;
    });
    const bReceived = new Promise<{
      conversationId: string;
      userId: string;
      name: string;
      expiresAt: string;
    }>((resolve, reject) => {
      clientB.on("chat:typing:from", resolve);
      setTimeout(
        () => reject(new Error("no chat:typing:from within 500ms")),
        500,
      );
    });

    const sentAt = Date.now();
    clientA.emit("chat:typing", { conversationId: convoId });

    const evt = await bReceived;
    const elapsed = Date.now() - sentAt;
    expect(elapsed).toBeLessThan(500); // AC2 explicit budget
    expect(evt.conversationId).toBe(convoId);
    expect(evt.userId).toBe(a.userId);
    expect(evt.name).toBe("Alice");
    expect(typeof evt.expiresAt).toBe("string");

    // Give the loop a beat to confirm A really didn't see its own typing.
    await new Promise((r) => setTimeout(r, 100));
    expect(aGotOwnTyping).toBe(false);

    clientA.disconnect();
    clientB.disconnect();
  });

  it("non-member emits chat:typing → no broadcast (silent drop)", async () => {
    const a = await seedAuthed();
    const db = rawPrisma();
    const bUser = await db.user.create({
      data: {
        tenantId: a.tenantId,
        email: `b-${Date.now()}-${Math.random()}@example.com`,
        passwordHash: "x",
        role: "MEMBER",
        isVerified: true,
      },
    });
    const cUser = await db.user.create({
      data: {
        tenantId: a.tenantId,
        email: `c-${Date.now()}-${Math.random()}@example.com`,
        passwordHash: "x",
        role: "MEMBER",
        isVerified: true,
      },
    });
    const bToken = signAccess({
      sub: bUser.id,
      tenantId: a.tenantId,
      role: "MEMBER",
    });
    const cToken = signAccess({
      sub: cUser.id,
      tenantId: a.tenantId,
      role: "MEMBER",
    });

    // Convo between A and B; C is NOT a member.
    const cre = await request(app)
      .post("/chat/conversations")
      .set("Authorization", `Bearer ${a.token}`)
      .send({ type: "DIRECT", otherUserId: bUser.id });
    const convoId = cre.body.data.id as string;

    const clientB = connect(bToken);
    const clientC = connect(cToken);
    await Promise.all([waitConnected(clientB), waitConnected(clientC)]);

    let bGot = false;
    clientB.on("chat:typing:from", () => {
      bGot = true;
    });

    // C tries to emit typing into the A↔B convo.
    clientC.emit("chat:typing", { conversationId: convoId });

    // Wait long enough that any broadcast would have arrived.
    await new Promise((r) => setTimeout(r, 300));
    expect(bGot).toBe(false);

    clientB.disconnect();
    clientC.disconnect();
  });

  it("bad payload (missing conversationId) → silently ignored", async () => {
    const a = await seedAuthed();
    const clientA = connect(a.token);
    await waitConnected(clientA);

    let received = false;
    clientA.on("chat:typing:from", () => {
      received = true;
    });

    clientA.emit("chat:typing", { wrong: "shape" });

    await new Promise((r) => setTimeout(r, 200));
    expect(received).toBe(false);

    clientA.disconnect();
  });
});
