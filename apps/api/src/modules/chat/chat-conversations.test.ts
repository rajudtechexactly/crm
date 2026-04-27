import { describe, it, expect } from "vitest";
import request from "supertest";
import { createApp } from "../../app.js";
import { rawPrisma } from "../../shared/db-escape.js";
import { createWithOwner } from "../tenants/repo.js";
import { signAccess } from "../../shared/jwt.js";

const app = createApp();

async function seedThreeUsersSameTenant(): Promise<{
  aId: string;
  aToken: string;
  bId: string;
  bToken: string;
  cId: string;
  cToken: string;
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
    data: { isVerified: true, role: "OWNER", name: "Alice" },
  });
  const bUser = await db.user.create({
    data: {
      tenantId: created.tenantId,
      email: `b-${Date.now()}@example.com`,
      passwordHash: "x",
      role: "MEMBER",
      isVerified: true,
      name: "Bob",
    },
  });
  const cUser = await db.user.create({
    data: {
      tenantId: created.tenantId,
      email: `c-${Date.now()}@example.com`,
      passwordHash: "x",
      role: "MEMBER",
      isVerified: true,
      name: "Carol",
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
    cId: cUser.id,
    cToken: signAccess({
      sub: cUser.id,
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

describe("GET /chat/conversations", () => {
  it("returns conversations I'm a member of with title + members + unread count", async () => {
    const { aToken, aId, bId, bToken, cId } = await seedThreeUsersSameTenant();

    // A ↔ B convo with 3 messages from A (B never reads)
    const ab = await startDirect(aToken, bId);
    for (const body of ["1", "2", "3"]) {
      await request(app)
        .post(`/chat/conversations/${ab}/messages`)
        .set("Authorization", `Bearer ${aToken}`)
        .send({ body });
    }
    // B ↔ C convo (1 msg, B is the sender)
    const bc = await startDirect(bToken, cId);
    await request(app)
      .post(`/chat/conversations/${bc}/messages`)
      .set("Authorization", `Bearer ${bToken}`)
      .send({ body: "hi C" });

    const res = await request(app)
      .get("/chat/conversations")
      .set("Authorization", `Bearer ${bToken}`);
    expect(res.status).toBe(200);
    expect(res.body.data).toHaveLength(2);

    const withA = res.body.data.find(
      (c: { members: Array<{ userId: string }> }) =>
        c.members.some((m) => m.userId === aId),
    );
    expect(withA.type).toBe("DIRECT");
    expect(withA.title).toBe("Alice");
    expect(withA.unreadCount).toBe(3);
    expect(withA.lastMessage).toBe("3");

    const withC = res.body.data.find(
      (c: { members: Array<{ userId: string }> }) =>
        c.members.some((m) => m.userId === cId),
    );
    expect(withC.title).toBe("Carol");
    // B is the sender; not counted as unread for B.
    expect(withC.unreadCount).toBe(0);
  });

  it("after marking read, unread count drops to 0", async () => {
    const { aToken, bId, bToken } = await seedThreeUsersSameTenant();
    const ab = await startDirect(aToken, bId);
    await request(app)
      .post(`/chat/conversations/${ab}/messages`)
      .set("Authorization", `Bearer ${aToken}`)
      .send({ body: "ping" });

    let res = await request(app)
      .get("/chat/conversations")
      .set("Authorization", `Bearer ${bToken}`);
    expect(res.body.data[0]!.unreadCount).toBe(1);

    await request(app)
      .post(`/chat/conversations/${ab}/read`)
      .set("Authorization", `Bearer ${bToken}`);

    res = await request(app)
      .get("/chat/conversations")
      .set("Authorization", `Bearer ${bToken}`);
    expect(res.body.data[0]!.unreadCount).toBe(0);
  });

  it("no DMs ever → empty array", async () => {
    const { bToken } = await seedThreeUsersSameTenant();
    const res = await request(app)
      .get("/chat/conversations")
      .set("Authorization", `Bearer ${bToken}`);
    expect(res.status).toBe(200);
    expect(res.body.data).toEqual([]);
  });

  it("DIRECT convo title is the OTHER member from each side's perspective", async () => {
    const { aToken, bToken, bId } = await seedThreeUsersSameTenant();
    const ab = await startDirect(aToken, bId);
    void ab;
    const aRes = await request(app)
      .get("/chat/conversations")
      .set("Authorization", `Bearer ${aToken}`);
    const bRes = await request(app)
      .get("/chat/conversations")
      .set("Authorization", `Bearer ${bToken}`);
    expect(aRes.body.data[0]!.title).toBe("Bob"); // A sees Bob
    expect(bRes.body.data[0]!.title).toBe("Alice"); // B sees Alice
  });
});
