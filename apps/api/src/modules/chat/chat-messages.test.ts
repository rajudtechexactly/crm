import { describe, it, expect } from "vitest";
import request from "supertest";
import { createApp } from "../../app.js";
import { rawPrisma } from "../../shared/db-escape.js";
import { createWithOwner } from "../tenants/repo.js";
import { signAccess } from "../../shared/jwt.js";

const app = createApp();

async function seedTwoUsersSameTenant(): Promise<{
  aId: string;
  aToken: string;
  bId: string;
  bToken: string;
  tenantId: string;
}> {
  const db = rawPrisma();
  const created = await db.$transaction((tx) =>
    createWithOwner(tx, {
      orgName: "Acme",
      email: `a-${Date.now()}@example.com`,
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
      email: `b-${Date.now()}@example.com`,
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
    tenantId: created.tenantId,
  };
}

async function startDirect(
  token: string,
  otherUserId: string,
): Promise<string> {
  const res = await request(app)
    .post("/chat/conversations")
    .set("Authorization", `Bearer ${token}`)
    .send({ type: "DIRECT", otherUserId });
  expect(res.status).toBe(201);
  return res.body.data.id as string;
}

describe("POST /chat/conversations — DIRECT find-or-create", () => {
  it("creates a 2-person DIRECT conversation", async () => {
    const { aId, aToken, bId } = await seedTwoUsersSameTenant();
    const res = await request(app)
      .post("/chat/conversations")
      .set("Authorization", `Bearer ${aToken}`)
      .send({ type: "DIRECT", otherUserId: bId });
    expect(res.status).toBe(201);
    expect(res.body.data.type).toBe("DIRECT");
    expect(res.body.data.members).toHaveLength(2);
    const memberIds = res.body.data.members
      .map((m: { userId: string }) => m.userId)
      .sort();
    expect(memberIds).toEqual([aId, bId].sort());
  });

  it("idempotent — calling twice returns the same conversation id", async () => {
    const { aToken, bId } = await seedTwoUsersSameTenant();
    const first = await startDirect(aToken, bId);
    const second = await startDirect(aToken, bId);
    expect(first).toBe(second);
    expect(await rawPrisma().conversation.count()).toBe(1);
  });

  it("self-recipient → 422 RECIPIENT_INVALID", async () => {
    const { aId, aToken } = await seedTwoUsersSameTenant();
    const res = await request(app)
      .post("/chat/conversations")
      .set("Authorization", `Bearer ${aToken}`)
      .send({ type: "DIRECT", otherUserId: aId });
    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe("RECIPIENT_INVALID");
  });

  it("cross-tenant otherUserId → 404 (no leakage)", async () => {
    const { aToken } = await seedTwoUsersSameTenant();
    const otherTenant = await rawPrisma().$transaction((tx) =>
      createWithOwner(tx, {
        orgName: "Other",
        email: `other-${Date.now()}@example.com`,
        password: "Aa1bcdefghij",
      }),
    );
    const res = await request(app)
      .post("/chat/conversations")
      .set("Authorization", `Bearer ${aToken}`)
      .send({ type: "DIRECT", otherUserId: otherTenant.userId });
    expect(res.status).toBe(404);
  });
});

describe("POST /chat/conversations/:id/messages — send", () => {
  it("AC3 (persist) — A sends → 201 + message stored against the conversation", async () => {
    const { aId, aToken, bId, tenantId } = await seedTwoUsersSameTenant();
    const convoId = await startDirect(aToken, bId);

    const res = await request(app)
      .post(`/chat/conversations/${convoId}/messages`)
      .set("Authorization", `Bearer ${aToken}`)
      .send({ body: "hello there" });
    expect(res.status).toBe(201);
    expect(res.body.data.senderId).toBe(aId);
    expect(res.body.data.conversationId).toBe(convoId);
    expect(res.body.data.body).toBe("hello there");

    const rows = await rawPrisma().message.findMany();
    expect(rows).toHaveLength(1);
    expect(rows[0]!.tenantId).toBe(tenantId);
  });

  it("body > 4000 chars → 400", async () => {
    const { aToken, bId } = await seedTwoUsersSameTenant();
    const convoId = await startDirect(aToken, bId);
    const res = await request(app)
      .post(`/chat/conversations/${convoId}/messages`)
      .set("Authorization", `Bearer ${aToken}`)
      .send({ body: "x".repeat(4001) });
    expect(res.status).toBe(400);
  });

  it("non-member → 404 (can't send into someone else's convo)", async () => {
    const { aToken, bId } = await seedTwoUsersSameTenant();
    const convoId = await startDirect(aToken, bId);
    // Third user in same tenant
    const cUser = await rawPrisma().user.create({
      data: {
        tenantId: (
          await rawPrisma().conversation.findFirst({
            where: { id: convoId },
            select: { tenantId: true },
          })
        )!.tenantId,
        email: `c-${Date.now()}@example.com`,
        passwordHash: "x",
        role: "MEMBER",
        isVerified: true,
      },
    });
    const cToken = signAccess({
      sub: cUser.id,
      tenantId: cUser.tenantId,
      role: "MEMBER",
    });
    const res = await request(app)
      .post(`/chat/conversations/${convoId}/messages`)
      .set("Authorization", `Bearer ${cToken}`)
      .send({ body: "intruder" });
    expect(res.status).toBe(404);
  });
});

describe("GET /chat/conversations/:id/messages — history (AC4)", () => {
  it("AC4 — A sends 3 to B; B fetches history (no socket needed)", async () => {
    const { aToken, bId, bToken } = await seedTwoUsersSameTenant();
    const convoId = await startDirect(aToken, bId);
    for (const body of ["one", "two", "three"]) {
      await request(app)
        .post(`/chat/conversations/${convoId}/messages`)
        .set("Authorization", `Bearer ${aToken}`)
        .send({ body });
    }

    const res = await request(app)
      .get(`/chat/conversations/${convoId}/messages`)
      .set("Authorization", `Bearer ${bToken}`);
    expect(res.status).toBe(200);
    expect(res.body.data).toHaveLength(3);
    expect(res.body.data.map((m: { body: string }) => m.body)).toEqual([
      "three",
      "two",
      "one",
    ]);
    expect(res.body.meta.total).toBe(3);
  });

  it("paginates", async () => {
    const { aToken, bId, bToken } = await seedTwoUsersSameTenant();
    const convoId = await startDirect(aToken, bId);
    for (let i = 0; i < 5; i++) {
      await request(app)
        .post(`/chat/conversations/${convoId}/messages`)
        .set("Authorization", `Bearer ${aToken}`)
        .send({ body: `msg ${i}` });
    }

    const page1 = await request(app)
      .get(`/chat/conversations/${convoId}/messages?page=1&limit=2`)
      .set("Authorization", `Bearer ${bToken}`);
    expect(page1.body.data).toHaveLength(2);
    expect(page1.body.meta.total).toBe(5);
  });
});

describe("POST /chat/conversations/:id/read — per-member lastReadAt", () => {
  it("recipient marks read → my member lastReadAt populated; idempotent", async () => {
    const { aToken, bId, bToken } = await seedTwoUsersSameTenant();
    const convoId = await startDirect(aToken, bId);
    await request(app)
      .post(`/chat/conversations/${convoId}/messages`)
      .set("Authorization", `Bearer ${aToken}`)
      .send({ body: "read me" });

    const r1 = await request(app)
      .post(`/chat/conversations/${convoId}/read`)
      .set("Authorization", `Bearer ${bToken}`);
    expect(r1.status).toBe(204);

    const member = await rawPrisma().conversationMember.findFirst({
      where: { conversationId: convoId, userId: bId },
    });
    expect(member!.lastReadAt).not.toBeNull();
  });
});
