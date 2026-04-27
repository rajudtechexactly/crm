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
 * Story 12.1+12.2+12.3 — boot a real Socket.IO server on a random port +
 * connect with a real socket.io-client. Stubbing Socket.IO would mean
 * reimplementing rooms + middleware; in-process spin-up is cheap (<200ms).
 */

const app = createApp();

let httpServer: HttpServer;
let port: number;
let baseUrl: string;

beforeEach(async () => {
  _resetGatewayForTest();
  httpServer = createServer(app);
  initGateway(httpServer);
  await new Promise<void>((resolve) => {
    httpServer.listen(0, () => {
      port = (httpServer.address() as AddressInfo).port;
      baseUrl = `http://127.0.0.1:${port}`;
      resolve();
    });
  });
});

afterEach(async () => {
  await closeGateway();
  await new Promise<void>((resolve) => httpServer.close(() => resolve()));
  _resetGatewayForTest();
});

async function seedAuthed(): Promise<{
  userId: string;
  tenantId: string;
  token: string;
}> {
  const created = await rawPrisma().$transaction((tx) =>
    createWithOwner(tx, {
      orgName: "Acme",
      email: `owner-${Date.now()}-${Math.random()}@example.com`,
      password: "Aa1bcdefghij",
    }),
  );
  await rawPrisma().user.update({
    where: { id: created.userId },
    data: { isVerified: true, role: "OWNER" },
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

function connect(token: string | null): ClientSocket {
  return ioClient(baseUrl, {
    auth: token ? { token } : undefined,
    transports: ["websocket"],
    reconnection: false,
    timeout: 3000,
  });
}

async function waitConnected(client: ClientSocket): Promise<void> {
  await new Promise<void>((resolve, reject) => {
    client.on("connect", resolve);
    client.on("connect_error", reject);
  });
}

describe("gateway integration — AC1 connect joins tenant room", () => {
  it("valid JWT connects + lands in tenant:{id} and user:{id} rooms", async () => {
    const { userId, tenantId, token } = await seedAuthed();
    const client = connect(token);
    await waitConnected(client);
    expect(client.connected).toBe(true);

    const { chatGateway } = await import("./gateway.js");
    const sockets = await chatGateway()
      .in(`tenant:${tenantId}`)
      .fetchSockets();
    expect(sockets.length).toBe(1);
    const userSockets = await chatGateway()
      .in(`user:${userId}`)
      .fetchSockets();
    expect(userSockets.length).toBe(1);

    client.disconnect();
  });
});

describe("gateway integration — AC2 invalid token refused", () => {
  it("garbage token → connect_error UNAUTHORIZED", async () => {
    const client = connect("not-a-jwt");
    const err = await new Promise<Error>((resolve, reject) => {
      client.on("connect", () =>
        reject(new Error("expected connect_error, got connect")),
      );
      client.on("connect_error", resolve);
      setTimeout(() => reject(new Error("no event within 1s")), 1500);
    });
    expect(err.message).toBe("UNAUTHORIZED");
    expect(client.connected).toBe(false);
  });

  it("missing token → connect_error UNAUTHORIZED", async () => {
    const client = connect(null);
    const err = await new Promise<Error>((resolve, reject) => {
      client.on("connect", () => reject(new Error("expected refusal")));
      client.on("connect_error", resolve);
      setTimeout(() => reject(new Error("no event within 1s")), 1500);
    });
    expect(err.message).toBe("UNAUTHORIZED");
  });
});

describe("gateway integration — AC3 real-time DM delivery via conversation room", () => {
  it("A creates DM + sends → B's socket receives chat:message:new within 1s", async () => {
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
    const bToken = signAccess({
      sub: bUser.id,
      tenantId: a.tenantId,
      role: "MEMBER",
    });

    // A creates the conversation FIRST so when B's socket connects, B's
    // membership row exists and B's socket joins the conversation room
    // automatically.
    const cre = await request(app)
      .post("/chat/conversations")
      .set("Authorization", `Bearer ${a.token}`)
      .send({ type: "DIRECT", otherUserId: bUser.id });
    const convoId = cre.body.data.id as string;

    const clientB = connect(bToken);
    await waitConnected(clientB);

    const received = new Promise<{ conversationId: string; body: string }>(
      (resolve, reject) => {
        clientB.on("chat:message:new", (payload) => resolve(payload));
        setTimeout(
          () => reject(new Error("no chat:message:new within 1s")),
          1500,
        );
      },
    );

    const sendRes = await request(app)
      .post(`/chat/conversations/${convoId}/messages`)
      .set("Authorization", `Bearer ${a.token}`)
      .send({ body: "hello B" });
    expect(sendRes.status).toBe(201);

    const payload = await received;
    expect(payload.conversationId).toBe(convoId);
    expect(payload.body).toBe("hello B");

    clientB.disconnect();
  });
});

describe("gateway integration — group fan-out via conversation room", () => {
  it("group send reaches all 3 members in real time with one emit", async () => {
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

    const cre = await request(app)
      .post("/chat/conversations")
      .set("Authorization", `Bearer ${a.token}`)
      .send({
        type: "GROUP",
        name: "Engineering",
        memberIds: [bUser.id, cUser.id],
      });
    const convoId = cre.body.data.id as string;

    const clientB = connect(bToken);
    const clientC = connect(cToken);
    await Promise.all([waitConnected(clientB), waitConnected(clientC)]);

    const bGot = new Promise<{ body: string }>((resolve, reject) => {
      clientB.on("chat:message:new", resolve);
      setTimeout(() => reject(new Error("B no event")), 1500);
    });
    const cGot = new Promise<{ body: string }>((resolve, reject) => {
      clientC.on("chat:message:new", resolve);
      setTimeout(() => reject(new Error("C no event")), 1500);
    });

    await request(app)
      .post(`/chat/conversations/${convoId}/messages`)
      .set("Authorization", `Bearer ${a.token}`)
      .send({ body: "team announcement" });

    const [b, c] = await Promise.all([bGot, cGot]);
    expect(b.body).toBe("team announcement");
    expect(c.body).toBe("team announcement");

    clientB.disconnect();
    clientC.disconnect();
  });

  it("addMember pulls existing socket into the conversation room (no reconnect)", async () => {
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
    const cToken = signAccess({
      sub: cUser.id,
      tenantId: a.tenantId,
      role: "MEMBER",
    });

    // Create group BEFORE C connects, with only A + B as members.
    const cre = await request(app)
      .post("/chat/conversations")
      .set("Authorization", `Bearer ${a.token}`)
      .send({ type: "GROUP", name: "G", memberIds: [bUser.id] });
    const convoId = cre.body.data.id as string;

    // C connects (NOT a member yet — won't auto-join the conv room).
    const clientC = connect(cToken);
    await waitConnected(clientC);

    const cAdded = new Promise<unknown>((resolve, reject) => {
      clientC.on("chat:conversation:added", resolve);
      setTimeout(() => reject(new Error("C no added event")), 1500);
    });

    // Now add C — server should joinUserToConversation, pushing C's socket
    // into the room without a reconnect.
    await request(app)
      .post(`/chat/conversations/${convoId}/members`)
      .set("Authorization", `Bearer ${a.token}`)
      .send({ userId: cUser.id });

    await cAdded;

    // After being added, C should receive subsequent messages.
    const cMsg = new Promise<{ body: string }>((resolve, reject) => {
      clientC.on("chat:message:new", resolve);
      setTimeout(() => reject(new Error("C no message")), 1500);
    });
    await request(app)
      .post(`/chat/conversations/${convoId}/messages`)
      .set("Authorization", `Bearer ${a.token}`)
      .send({ body: "welcome C" });
    const got = await cMsg;
    expect(got.body).toBe("welcome C");

    clientC.disconnect();
  });
});
