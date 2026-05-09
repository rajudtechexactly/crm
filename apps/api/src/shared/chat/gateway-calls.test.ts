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
import { _resetCallsForTest } from "./calls.js";

/**
 * Story 12.6 — Call signaling tests.
 *
 * Covers AC2 (group cap of 4) + AC3 (disconnect cleanup) + the safety
 * properties of the SDP/ICE relay (only participants of a call can send,
 * only their target receives). Media (RTCPeerConnection) is not exercised
 * here — this is a signaling-only suite.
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
      email: `owner-${Date.now()}-${Math.random()}@example.com`,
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
    name,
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

function once<T = unknown>(c: ClientSocket, event: string, ms = 1000): Promise<T> {
  return new Promise((resolve, reject) => {
    c.once(event, (p: T) => resolve(p));
    setTimeout(() => reject(new Error(`timeout waiting for ${event}`)), ms);
  });
}

async function createDirectConvo(token: string, otherUserId: string) {
  const res = await request(app)
    .post("/chat/conversations")
    .set("Authorization", `Bearer ${token}`)
    .send({ type: "DIRECT", otherUserId });
  return res.body.data.id as string;
}

async function createGroupConvo(
  token: string,
  name: string,
  memberIds: string[],
) {
  const res = await request(app)
    .post("/chat/conversations")
    .set("Authorization", `Bearer ${token}`)
    .send({ type: "GROUP", name, memberIds });
  return res.body.data.id as string;
}

describe("Story 12.6 — call signaling", () => {
  it("DIRECT call:invite → other member receives call:incoming with same callId", async () => {
    const a = await seedOwner("Alice");
    const b = await seedMember(a.tenantId, "Bob");
    const convoId = await createDirectConvo(a.token, b.userId);

    const clientA = connect(a.token);
    const clientB = connect(b.token);
    await Promise.all([waitConnected(clientA), waitConnected(clientB)]);

    const bIncoming = once<{ callId: string; mode: string; fromUserId: string }>(
      clientB,
      "call:incoming",
    );
    const aRoster = once<{ callId: string }>(clientA, "call:participants");

    clientA.emit("call:invite", { conversationId: convoId, mode: "VIDEO" });

    const incoming = await bIncoming;
    const roster = await aRoster;
    expect(incoming.callId).toBe(roster.callId);
    expect(incoming.mode).toBe("VIDEO");
    expect(incoming.fromUserId).toBe(a.userId);

    clientA.disconnect();
    clientB.disconnect();
  });

  it("GROUP call:invite with 5+ members → call:rejected GROUP_TOO_LARGE", async () => {
    const a = await seedOwner("Alice");
    const m2 = await seedMember(a.tenantId, "B");
    const m3 = await seedMember(a.tenantId, "C");
    const m4 = await seedMember(a.tenantId, "D");
    const m5 = await seedMember(a.tenantId, "E");
    const convoId = await createGroupConvo(a.token, "Big group", [
      m2.userId,
      m3.userId,
      m4.userId,
      m5.userId,
    ]);

    const clientA = connect(a.token);
    await waitConnected(clientA);

    const rejected = once<{ reason: string }>(clientA, "call:rejected");
    clientA.emit("call:invite", { conversationId: convoId, mode: "VIDEO" });
    const evt = await rejected;
    expect(evt.reason).toBe("GROUP_TOO_LARGE");

    clientA.disconnect();
  });

  it("call:accept adds invitee + broadcasts call:participants to everyone in the call", async () => {
    const a = await seedOwner("Alice");
    const b = await seedMember(a.tenantId, "Bob");
    const convoId = await createDirectConvo(a.token, b.userId);

    const clientA = connect(a.token);
    const clientB = connect(b.token);
    await Promise.all([waitConnected(clientA), waitConnected(clientB)]);

    // Track every roster snapshot A receives (invite-time + post-accept).
    const aRosters: { participants: { userId: string }[] }[] = [];
    clientA.on("call:participants", (p) => {
      aRosters.push(p as never);
    });

    const bIncoming = once<{ callId: string }>(clientB, "call:incoming");
    clientA.emit("call:invite", { conversationId: convoId, mode: "VIDEO" });
    const inv = await bIncoming;

    const bPost = once<{ participants: { userId: string }[] }>(
      clientB,
      "call:participants",
    );

    clientB.emit("call:accept", { callId: inv.callId });

    const bRoster = await bPost;
    // Give A a beat to receive the post-accept broadcast too.
    await new Promise((r) => setTimeout(r, 100));

    expect(aRosters.length).toBeGreaterThanOrEqual(2); // invite-echo + post-accept
    const lastA = aRosters[aRosters.length - 1]!;
    const aIds = lastA.participants.map((p) => p.userId).sort();
    const bIds = bRoster.participants.map((p) => p.userId).sort();
    expect(aIds).toEqual([a.userId, b.userId].sort());
    expect(bIds).toEqual([a.userId, b.userId].sort());

    clientA.disconnect();
    clientB.disconnect();
  });

  it("5th call:accept on a 4-participant call → call:rejected CALL_FULL", async () => {
    // GROUP with 5 members exists but cap-at-invite-time would block; for
    // this test, build a 4-member group, fill the call to 4, then try to
    // add a 5th by directly invoking addParticipant via a synthesized late
    // joiner attempt. Rather than that, use the public surface: use a 4-
    // member group, all 4 accept (cap is fine), then make the 4-member
    // group have a 5th (added after invite) and have them try to accept —
    // but the invite was issued for 4 only, so the 5th was never invited.
    //
    // Simplest valid path that exercises addParticipant's CALL_FULL guard:
    // build a 5-member group, run invite (5 ≤ 5? wait, group cap is "if
    // members > 4 reject"). So invite for a 5-member group is rejected.
    //
    // Test the lower-level guard instead by invoking addParticipant
    // directly — that's where CALL_FULL lives. (See unit test below.)
    const { _MAX_PARTICIPANTS, addParticipant, createCall } = await import(
      "./calls.js"
    );
    expect(_MAX_PARTICIPANTS).toBe(4);
    const state = createCall({
      tenantId: "t",
      conversationId: "c",
      conversationType: "GROUP",
      mode: "VIDEO",
      initiator: { userId: "u1", name: "U1", socketId: "s1" },
      invitedUserIds: ["u2", "u3", "u4", "u5"],
    });
    expect(addParticipant(state.callId, { userId: "u2", name: "U2", socketId: "s2" }).ok).toBe(true);
    expect(addParticipant(state.callId, { userId: "u3", name: "U3", socketId: "s3" }).ok).toBe(true);
    expect(addParticipant(state.callId, { userId: "u4", name: "U4", socketId: "s4" }).ok).toBe(true);
    const fifth = addParticipant(state.callId, {
      userId: "u5",
      name: "U5",
      socketId: "s5",
    });
    expect(fifth.ok).toBe(false);
    if (!fifth.ok) expect(fifth.reason).toBe("CALL_FULL");
  });

  it("call:offer from a non-participant → silent drop (target receives nothing)", async () => {
    const a = await seedOwner("Alice");
    const b = await seedMember(a.tenantId, "Bob");
    const c = await seedMember(a.tenantId, "Carol");
    const convoId = await createDirectConvo(a.token, b.userId);

    const clientA = connect(a.token);
    const clientB = connect(b.token);
    const clientC = connect(c.token);
    await Promise.all([
      waitConnected(clientA),
      waitConnected(clientB),
      waitConnected(clientC),
    ]);

    const bIncoming = once<{ callId: string }>(clientB, "call:incoming");
    clientA.emit("call:invite", { conversationId: convoId, mode: "AUDIO" });
    const inv = await bIncoming;
    clientB.emit("call:accept", { callId: inv.callId });
    await new Promise((r) => setTimeout(r, 100));

    let bGotOffer = false;
    clientB.on("call:offer", () => {
      bGotOffer = true;
    });
    // C is not a participant — should be dropped.
    clientC.emit("call:offer", {
      callId: inv.callId,
      toUserId: b.userId,
      sdp: { type: "offer", sdp: "v=0..." },
    });
    await new Promise((r) => setTimeout(r, 200));
    expect(bGotOffer).toBe(false);

    clientA.disconnect();
    clientB.disconnect();
    clientC.disconnect();
  });

  it("call:offer between participants → target receives relayed payload with fromUserId", async () => {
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
    // Wait for the participants broadcast post-accept so both are registered.
    await new Promise((r) => setTimeout(r, 100));

    const bGetsOffer = once<{
      callId: string;
      fromUserId: string;
      sdp: { type: string; sdp: string };
    }>(clientB, "call:offer");

    clientA.emit("call:offer", {
      callId: inv.callId,
      toUserId: b.userId,
      sdp: { type: "offer", sdp: "v=0\nfake" },
    });

    const got = await bGetsOffer;
    expect(got.callId).toBe(inv.callId);
    expect(got.fromUserId).toBe(a.userId);
    expect(got.sdp.type).toBe("offer");
    expect(got.sdp.sdp).toBe("v=0\nfake");

    clientA.disconnect();
    clientB.disconnect();
  });

  it("DIRECT call:reject → both sides receive call:ended", async () => {
    const a = await seedOwner("Alice");
    const b = await seedMember(a.tenantId, "Bob");
    const convoId = await createDirectConvo(a.token, b.userId);

    const clientA = connect(a.token);
    const clientB = connect(b.token);
    await Promise.all([waitConnected(clientA), waitConnected(clientB)]);

    const bIncoming = once<{ callId: string }>(clientB, "call:incoming");
    clientA.emit("call:invite", { conversationId: convoId, mode: "AUDIO" });
    const inv = await bIncoming;

    const aEnded = once<{ callId: string; reason: string }>(
      clientA,
      "call:ended",
    );
    const bEnded = once<{ callId: string; reason: string }>(
      clientB,
      "call:ended",
    );

    clientB.emit("call:reject", { callId: inv.callId, reason: "DECLINED" });

    const ae = await aEnded;
    const be = await bEnded;
    expect(ae.callId).toBe(inv.callId);
    expect(ae.reason).toBe("DECLINED");
    expect(be.callId).toBe(inv.callId);

    clientA.disconnect();
    clientB.disconnect();
  });

  it("call:cancel by initiator → invitee receives call:ended", async () => {
    const a = await seedOwner("Alice");
    const b = await seedMember(a.tenantId, "Bob");
    const convoId = await createDirectConvo(a.token, b.userId);

    const clientA = connect(a.token);
    const clientB = connect(b.token);
    await Promise.all([waitConnected(clientA), waitConnected(clientB)]);

    const bIncoming = once<{ callId: string }>(clientB, "call:incoming");
    clientA.emit("call:invite", { conversationId: convoId, mode: "AUDIO" });
    const inv = await bIncoming;

    const bEnded = once<{ callId: string }>(clientB, "call:ended");
    clientA.emit("call:cancel", { callId: inv.callId });
    const evt = await bEnded;
    expect(evt.callId).toBe(inv.callId);

    clientA.disconnect();
    clientB.disconnect();
  });

  it("disconnect of a participant → others receive call:participant-left", async () => {
    const a = await seedOwner("Alice");
    const b = await seedMember(a.tenantId, "Bob");
    const c = await seedMember(a.tenantId, "Carol");
    const convoId = await createGroupConvo(a.token, "Trio", [
      b.userId,
      c.userId,
    ]);

    const clientA = connect(a.token);
    const clientB = connect(b.token);
    const clientC = connect(c.token);
    await Promise.all([
      waitConnected(clientA),
      waitConnected(clientB),
      waitConnected(clientC),
    ]);

    const bIncoming = once<{ callId: string }>(clientB, "call:incoming");
    clientA.emit("call:invite", { conversationId: convoId, mode: "VIDEO" });
    const inv = await bIncoming;
    clientB.emit("call:accept", { callId: inv.callId });
    clientC.emit("call:accept", { callId: inv.callId });
    await new Promise((r) => setTimeout(r, 100));

    const aLeft = once<{ userId: string }>(clientA, "call:participant-left");
    const cLeft = once<{ userId: string }>(clientC, "call:participant-left");
    clientB.disconnect();

    const aEvt = await aLeft;
    const cEvt = await cLeft;
    expect(aEvt.userId).toBe(b.userId);
    expect(cEvt.userId).toBe(b.userId);

    clientA.disconnect();
    clientC.disconnect();
  });

  it("call:recording-start by initiator → all participants receive call:state with recording: true", async () => {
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
    await new Promise((r) => setTimeout(r, 100));

    const bRecState = new Promise<{
      callId: string;
      fromUserId: string;
      recording: boolean;
    }>((resolve) => {
      clientB.on("call:state", (p) => {
        const evt = p as { recording?: boolean };
        if (evt.recording === true) resolve(p as never);
      });
    });
    clientA.emit("call:recording-start", { callId: inv.callId });

    const evt = await bRecState;
    expect(evt.callId).toBe(inv.callId);
    expect(evt.fromUserId).toBe(a.userId);
    expect(evt.recording).toBe(true);

    clientA.disconnect();
    clientB.disconnect();
  });

  it("call:recording-start by non-initiator → silently dropped (initiator receives nothing)", async () => {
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
    await new Promise((r) => setTimeout(r, 100));

    let aGotRecState = false;
    clientA.on("call:state", (p) => {
      const evt = p as { recording?: boolean };
      if (evt.recording === true) aGotRecState = true;
    });
    clientB.emit("call:recording-start", { callId: inv.callId });
    await new Promise((r) => setTimeout(r, 200));
    expect(aGotRecState).toBe(false);

    clientA.disconnect();
    clientB.disconnect();
  });

  it("call:state from a participant → other participants receive the broadcast", async () => {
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
    await new Promise((r) => setTimeout(r, 100));

    const bState = once<{
      callId: string;
      fromUserId: string;
      audio: boolean;
      video: boolean;
    }>(clientB, "call:state");
    clientA.emit("call:state", {
      callId: inv.callId,
      audio: false,
      video: true,
    });
    const evt = await bState;
    expect(evt.fromUserId).toBe(a.userId);
    expect(evt.audio).toBe(false);
    expect(evt.video).toBe(true);

    clientA.disconnect();
    clientB.disconnect();
  });
});
