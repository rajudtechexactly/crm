import { describe, it, expect } from "vitest";
import request from "supertest";
import { createApp } from "../../app.js";
import { rawPrisma } from "../../shared/db-escape.js";
import { createWithOwner } from "../tenants/repo.js";
import { signAccess } from "../../shared/jwt.js";

const app = createApp();

async function seedChannelTenant() {
  const db = rawPrisma();
  const created = await db.$transaction((tx) =>
    createWithOwner(tx, {
      orgName: "Acme",
      email: `owner-${Date.now()}-${Math.random()}@example.com`,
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

describe("Story 12.3 — Group Channels", () => {
  it("AC1 — 5-member channel: creator posts, all 5 members see the message", async () => {
    const { owner, newMember } = await seedChannelTenant();
    const m2 = await newMember("Alice");
    const m3 = await newMember("Bob");
    const m4 = await newMember("Carol");
    const m5 = await newMember("Dave");

    const cre = await request(app)
      .post("/chat/conversations")
      .set("Authorization", `Bearer ${owner.token}`)
      .send({
        type: "GROUP",
        name: "sales",
        memberIds: [m2.id, m3.id, m4.id, m5.id],
      });
    expect(cre.status).toBe(201);
    expect(cre.body.data.members).toHaveLength(5);

    const channelId = cre.body.data.id as string;
    const post = await request(app)
      .post(`/chat/conversations/${channelId}/messages`)
      .set("Authorization", `Bearer ${owner.token}`)
      .send({ body: "Q4 numbers are in" });
    expect(post.status).toBe(201);

    // Every member's history fetch returns the message — no per-member fan-out
    // logic, just one row in the conversation.
    for (const tok of [owner.token, m2.token, m3.token, m4.token, m5.token]) {
      const res = await request(app)
        .get(`/chat/conversations/${channelId}/messages`)
        .set("Authorization", `Bearer ${tok}`);
      expect(res.status).toBe(200);
      expect(res.body.data).toHaveLength(1);
      expect(res.body.data[0]!.body).toBe("Q4 numbers are in");
    }

    // Defensive — exactly one row in DB (no accidental per-member fan-out).
    const rows = await rawPrisma().message.findMany({
      where: { conversationId: channelId },
    });
    expect(rows).toHaveLength(1);
  });

  it("AC2 — non-member same-tenant tries to post → 403 FORBIDDEN", async () => {
    const { owner, newMember } = await seedChannelTenant();
    const m2 = await newMember("Alice");
    const outsider = await newMember("Outsider");

    const cre = await request(app)
      .post("/chat/conversations")
      .set("Authorization", `Bearer ${owner.token}`)
      .send({
        type: "GROUP",
        name: "engineering",
        memberIds: [m2.id], // outsider deliberately excluded
      });
    const channelId = cre.body.data.id as string;

    const res = await request(app)
      .post(`/chat/conversations/${channelId}/messages`)
      .set("Authorization", `Bearer ${outsider.token}`)
      .send({ body: "let me in" });
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe("FORBIDDEN");

    // No message persisted.
    expect(
      await rawPrisma().message.count({ where: { conversationId: channelId } }),
    ).toBe(0);
  });

  it("cross-tenant outsider posting → still 404 (enumeration defense)", async () => {
    const { owner, newMember } = await seedChannelTenant();
    const m2 = await newMember("Alice");
    const cre = await request(app)
      .post("/chat/conversations")
      .set("Authorization", `Bearer ${owner.token}`)
      .send({ type: "GROUP", name: "private", memberIds: [m2.id] });
    const channelId = cre.body.data.id as string;

    // A user in a totally different tenant.
    const otherTenant = await rawPrisma().$transaction((tx) =>
      createWithOwner(tx, {
        orgName: "Other",
        email: `other-${Date.now()}@example.com`,
        password: "Aa1bcdefghij",
      }),
    );
    const otherToken = signAccess({
      sub: otherTenant.userId,
      tenantId: otherTenant.tenantId,
      role: "OWNER",
    });

    const res = await request(app)
      .post(`/chat/conversations/${channelId}/messages`)
      .set("Authorization", `Bearer ${otherToken}`)
      .send({ body: "snooping" });
    // Tenant scoping hides the convo entirely from the other tenant — 404,
    // not 403, so we don't leak that the channel exists.
    expect(res.status).toBe(404);
  });

  it("channel name with leading # is preserved verbatim through create + list", async () => {
    const { owner, newMember } = await seedChannelTenant();
    const m2 = await newMember("Alice");
    const cre = await request(app)
      .post("/chat/conversations")
      .set("Authorization", `Bearer ${owner.token}`)
      .send({
        type: "GROUP",
        name: "#general",
        memberIds: [m2.id],
      });
    expect(cre.status).toBe(201);
    expect(cre.body.data.title).toBe("#general"); // not "##general"

    const list = await request(app)
      .get("/chat/conversations")
      .set("Authorization", `Bearer ${owner.token}`);
    const found = list.body.data.find(
      (c: { id: string }) => c.id === cre.body.data.id,
    );
    expect(found.title).toBe("#general");
  });
});
