import { describe, it, expect } from "vitest";
import request from "supertest";
import { createApp } from "../../app.js";
import { rawPrisma } from "../../shared/db-escape.js";
import { createWithOwner } from "../tenants/repo.js";
import { signAccess } from "../../shared/jwt.js";

const app = createApp();

async function seedTenant() {
  const db = rawPrisma();
  const created = await db.$transaction((tx) =>
    createWithOwner(tx, {
      orgName: "Acme",
      email: `owner-${Date.now()}@example.com`,
      password: "Aa1bcdefghij",
    }),
  );
  await db.user.update({
    where: { id: created.userId },
    data: { isVerified: true, role: "OWNER", name: "Owner" },
  });
  async function newMember(name: string) {
    const u = await db.user.create({
      data: {
        tenantId: created.tenantId,
        email: `${name.toLowerCase()}-${Date.now()}-${Math.random()}@example.com`,
        passwordHash: "x",
        role: "MEMBER",
        isVerified: true,
        name,
      },
    });
    return {
      id: u.id,
      token: signAccess({
        sub: u.id,
        tenantId: created.tenantId,
        role: "MEMBER",
      }),
    };
  }
  return {
    tenantId: created.tenantId,
    owner: {
      id: created.userId,
      token: signAccess({
        sub: created.userId,
        tenantId: created.tenantId,
        role: "OWNER",
      }),
    },
    newMember,
  };
}

describe("POST /chat/conversations — GROUP create", () => {
  it("creates a GROUP convo with creator + listed members", async () => {
    const { owner, newMember } = await seedTenant();
    const b = await newMember("Bob");
    const c = await newMember("Carol");

    const res = await request(app)
      .post("/chat/conversations")
      .set("Authorization", `Bearer ${owner.token}`)
      .send({ type: "GROUP", name: "Engineering", memberIds: [b.id, c.id] });
    expect(res.status).toBe(201);
    expect(res.body.data.type).toBe("GROUP");
    expect(res.body.data.title).toBe("Engineering");
    expect(res.body.data.members).toHaveLength(3); // creator + 2
    const ids = res.body.data.members.map((m: { userId: string }) => m.userId).sort();
    expect(ids).toEqual([owner.id, b.id, c.id].sort());
  });

  it("creates separate GROUP convos on repeat calls (NOT idempotent like DIRECT)", async () => {
    const { owner, newMember } = await seedTenant();
    const b = await newMember("Bob");
    const r1 = await request(app)
      .post("/chat/conversations")
      .set("Authorization", `Bearer ${owner.token}`)
      .send({ type: "GROUP", name: "G1", memberIds: [b.id] });
    const r2 = await request(app)
      .post("/chat/conversations")
      .set("Authorization", `Bearer ${owner.token}`)
      .send({ type: "GROUP", name: "G1", memberIds: [b.id] });
    expect(r1.body.data.id).not.toBe(r2.body.data.id);
    expect(await rawPrisma().conversation.count({ where: { type: "GROUP" } })).toBe(2);
  });

  it("memberIds containing the creator is dedup'd (not added twice)", async () => {
    const { owner, newMember } = await seedTenant();
    const b = await newMember("Bob");
    const res = await request(app)
      .post("/chat/conversations")
      .set("Authorization", `Bearer ${owner.token}`)
      .send({
        type: "GROUP",
        name: "G",
        memberIds: [owner.id, b.id, b.id], // self + duplicate
      });
    expect(res.status).toBe(201);
    expect(res.body.data.members).toHaveLength(2); // creator + Bob, no dup
  });

  it("empty memberIds (only self after dedup) → 422 GROUP_NO_MEMBERS", async () => {
    const { owner } = await seedTenant();
    const res = await request(app)
      .post("/chat/conversations")
      .set("Authorization", `Bearer ${owner.token}`)
      .send({ type: "GROUP", name: "Solo", memberIds: [owner.id] });
    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe("GROUP_NO_MEMBERS");
  });

  it("cross-tenant member id → 404 (no leakage, no convo created)", async () => {
    const { owner } = await seedTenant();
    const otherTenant = await rawPrisma().$transaction((tx) =>
      createWithOwner(tx, {
        orgName: "Other",
        email: `other-${Date.now()}@example.com`,
        password: "Aa1bcdefghij",
      }),
    );
    const res = await request(app)
      .post("/chat/conversations")
      .set("Authorization", `Bearer ${owner.token}`)
      .send({
        type: "GROUP",
        name: "Sneaky",
        memberIds: [otherTenant.userId],
      });
    expect(res.status).toBe(404);
    expect(await rawPrisma().conversation.count()).toBe(0);
  });
});

describe("Group member management", () => {
  it("addMember → idempotent + returns the conversation with the new member listed", async () => {
    const { owner, newMember } = await seedTenant();
    const b = await newMember("Bob");
    const c = await newMember("Carol");
    const cre = await request(app)
      .post("/chat/conversations")
      .set("Authorization", `Bearer ${owner.token}`)
      .send({ type: "GROUP", name: "G", memberIds: [b.id] });
    const convoId = cre.body.data.id as string;

    const r1 = await request(app)
      .post(`/chat/conversations/${convoId}/members`)
      .set("Authorization", `Bearer ${owner.token}`)
      .send({ userId: c.id });
    expect(r1.status).toBe(200);
    expect(r1.body.data.members.map((m: { userId: string }) => m.userId)).toContain(c.id);

    // Idempotent — second add doesn't error.
    const r2 = await request(app)
      .post(`/chat/conversations/${convoId}/members`)
      .set("Authorization", `Bearer ${owner.token}`)
      .send({ userId: c.id });
    expect(r2.status).toBe(200);
    expect(
      await rawPrisma().conversationMember.count({
        where: { conversationId: convoId, userId: c.id },
      }),
    ).toBe(1);
  });

  it("addMember on DIRECT convo → 422 ADD_MEMBER_NOT_GROUP", async () => {
    const { owner, newMember } = await seedTenant();
    const b = await newMember("Bob");
    const c = await newMember("Carol");
    const direct = await request(app)
      .post("/chat/conversations")
      .set("Authorization", `Bearer ${owner.token}`)
      .send({ type: "DIRECT", otherUserId: b.id });
    const res = await request(app)
      .post(`/chat/conversations/${direct.body.data.id}/members`)
      .set("Authorization", `Bearer ${owner.token}`)
      .send({ userId: c.id });
    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe("ADD_MEMBER_NOT_GROUP");
  });

  it("removeMember (other) → only creator allowed", async () => {
    const { owner, newMember } = await seedTenant();
    const b = await newMember("Bob");
    const c = await newMember("Carol");
    const cre = await request(app)
      .post("/chat/conversations")
      .set("Authorization", `Bearer ${owner.token}`)
      .send({ type: "GROUP", name: "G", memberIds: [b.id, c.id] });
    const convoId = cre.body.data.id as string;

    // Bob (not creator) tries to remove Carol → 403
    const denied = await request(app)
      .delete(`/chat/conversations/${convoId}/members/${c.id}`)
      .set("Authorization", `Bearer ${b.token}`);
    expect(denied.status).toBe(403);

    // Owner (creator) removes Carol → 204
    const okRes = await request(app)
      .delete(`/chat/conversations/${convoId}/members/${c.id}`)
      .set("Authorization", `Bearer ${owner.token}`);
    expect(okRes.status).toBe(204);
    // Carol no longer in the convo from the DB perspective.
    expect(
      await rawPrisma().conversationMember.count({
        where: { conversationId: convoId, userId: c.id },
      }),
    ).toBe(0);
  });

  it("removeMember (self) → anyone can leave", async () => {
    const { owner, newMember } = await seedTenant();
    const b = await newMember("Bob");
    const cre = await request(app)
      .post("/chat/conversations")
      .set("Authorization", `Bearer ${owner.token}`)
      .send({ type: "GROUP", name: "G", memberIds: [b.id] });
    const convoId = cre.body.data.id as string;

    const res = await request(app)
      .delete(`/chat/conversations/${convoId}/members/${b.id}`)
      .set("Authorization", `Bearer ${b.token}`);
    expect(res.status).toBe(204);
    // After leaving, Bob can no longer see the convo.
    const list = await request(app)
      .get("/chat/conversations")
      .set("Authorization", `Bearer ${b.token}`);
    expect(list.body.data).toHaveLength(0);
  });
});

describe("Group send + history", () => {
  it("everyone in the group can see the same thread", async () => {
    const { owner, newMember } = await seedTenant();
    const b = await newMember("Bob");
    const c = await newMember("Carol");
    const cre = await request(app)
      .post("/chat/conversations")
      .set("Authorization", `Bearer ${owner.token}`)
      .send({ type: "GROUP", name: "G", memberIds: [b.id, c.id] });
    const convoId = cre.body.data.id as string;

    await request(app)
      .post(`/chat/conversations/${convoId}/messages`)
      .set("Authorization", `Bearer ${owner.token}`)
      .send({ body: "from owner" });
    await request(app)
      .post(`/chat/conversations/${convoId}/messages`)
      .set("Authorization", `Bearer ${b.token}`)
      .send({ body: "from bob" });

    for (const tok of [owner.token, b.token, c.token]) {
      const res = await request(app)
        .get(`/chat/conversations/${convoId}/messages`)
        .set("Authorization", `Bearer ${tok}`);
      expect(res.status).toBe(200);
      expect(res.body.data.map((m: { body: string }) => m.body).sort()).toEqual([
        "from bob",
        "from owner",
      ]);
    }
  });

  it("non-member can't see the thread → 404", async () => {
    const { owner, newMember } = await seedTenant();
    const b = await newMember("Bob");
    const c = await newMember("Carol");
    const cre = await request(app)
      .post("/chat/conversations")
      .set("Authorization", `Bearer ${owner.token}`)
      .send({ type: "GROUP", name: "G", memberIds: [b.id] });
    const convoId = cre.body.data.id as string;
    // Carol isn't a member.
    const res = await request(app)
      .get(`/chat/conversations/${convoId}/messages`)
      .set("Authorization", `Bearer ${c.token}`);
    expect(res.status).toBe(404);
  });
});
