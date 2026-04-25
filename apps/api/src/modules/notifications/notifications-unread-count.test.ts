import { describe, it, expect } from "vitest";
import request from "supertest";
import { createApp } from "../../app.js";
import { rawPrisma } from "../../shared/db-escape.js";
import { createWithOwner } from "../tenants/repo.js";
import { signAccess } from "../../shared/jwt.js";
import bcrypt from "bcryptjs";

const app = createApp();

async function seedOwner(orgName: string) {
  const db = rawPrisma();
  const created = await db.$transaction((tx) =>
    createWithOwner(tx, {
      orgName,
      email: `${orgName.toLowerCase()}-owner@example.com`,
      password: "Aa1bcdefghij",
    }),
  );
  await db.user.update({
    where: { id: created.userId },
    data: { isVerified: true, role: "OWNER" },
  });
  return {
    tenantId: created.tenantId,
    userId: created.userId,
    token: signAccess({
      sub: created.userId,
      tenantId: created.tenantId,
      role: "OWNER",
    }),
  };
}

async function seedSecondMember(tenantId: string) {
  const passwordHash = await bcrypt.hash("Aa1bcdefghij", 4);
  const u = await rawPrisma().user.create({
    data: {
      tenantId,
      email: `member-${Math.random().toString(36).slice(2, 8)}@example.com`,
      passwordHash,
      role: "MEMBER",
      isVerified: true,
    },
  });
  return { userId: u.id };
}

describe("GET /notifications/unread-count", () => {
  it("counts only the caller's unread notifications", async () => {
    const a = await seedOwner("Alpha");
    const member = await seedSecondMember(a.tenantId);
    // 2 unread for the owner, 1 read for the owner, 5 unread for the member.
    await rawPrisma().notification.createMany({
      data: [
        { tenantId: a.tenantId, userId: a.userId, type: "INVOICE_PAID", title: "u1" },
        { tenantId: a.tenantId, userId: a.userId, type: "INVOICE_PAID", title: "u2" },
        { tenantId: a.tenantId, userId: a.userId, type: "INVOICE_PAID", title: "r1", readAt: new Date() },
        ...Array.from({ length: 5 }, (_, i) => ({
          tenantId: a.tenantId,
          userId: member.userId,
          type: "INVOICE_PAID" as const,
          title: `m${i}`,
        })),
      ],
    });

    const res = await request(app)
      .get("/notifications/unread-count")
      .set("Authorization", `Bearer ${a.token}`);
    expect(res.status).toBe(200);
    expect(res.body.data).toEqual({ count: 2 });
  });

  it("returns 0 when caller has no unread notifications", async () => {
    const a = await seedOwner("Alpha");
    const res = await request(app)
      .get("/notifications/unread-count")
      .set("Authorization", `Bearer ${a.token}`);
    expect(res.status).toBe(200);
    expect(res.body.data).toEqual({ count: 0 });
  });
});
