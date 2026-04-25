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
  return {
    userId: u.id,
    token: signAccess({ sub: u.id, tenantId, role: "MEMBER" }),
  };
}

async function seedNotification(tenantId: string, userId: string): Promise<string> {
  const row = await rawPrisma().notification.create({
    data: { tenantId, userId, type: "INVOICE_PAID", title: "test" },
  });
  return row.id;
}

describe("POST /notifications/:id/read", () => {
  it("AC2: flips readAt and returns 200", async () => {
    const a = await seedOwner("Alpha");
    const id = await seedNotification(a.tenantId, a.userId);

    const res = await request(app)
      .post(`/notifications/${id}/read`)
      .set("Authorization", `Bearer ${a.token}`);
    expect(res.status).toBe(200);
    expect(res.body.data.readAt).not.toBeNull();

    const row = await rawPrisma().notification.findUnique({ where: { id } });
    expect(row!.readAt).not.toBeNull();
  });

  it("idempotent — re-reading an already-read row returns 200, no change", async () => {
    const a = await seedOwner("Alpha");
    const id = await seedNotification(a.tenantId, a.userId);

    const r1 = await request(app)
      .post(`/notifications/${id}/read`)
      .set("Authorization", `Bearer ${a.token}`);
    expect(r1.status).toBe(200);
    const firstReadAt = r1.body.data.readAt;

    const r2 = await request(app)
      .post(`/notifications/${id}/read`)
      .set("Authorization", `Bearer ${a.token}`);
    expect(r2.status).toBe(200);
    // Same timestamp on the second call (we didn't re-flip).
    expect(r2.body.data.readAt).toBe(firstReadAt);
  });

  it("cross-tenant id → 404", async () => {
    const a = await seedOwner("Alpha");
    const b = await seedOwner("Bravo");
    const bId = await seedNotification(b.tenantId, b.userId);

    const res = await request(app)
      .post(`/notifications/${bId}/read`)
      .set("Authorization", `Bearer ${a.token}`);
    expect(res.status).toBe(404);
  });

  it("same-tenant, different-user id → 404 (no existence leak)", async () => {
    const a = await seedOwner("Alpha");
    const member = await seedSecondMember(a.tenantId);
    // Notification belongs to the owner.
    const ownerId = await seedNotification(a.tenantId, a.userId);

    const res = await request(app)
      .post(`/notifications/${ownerId}/read`)
      .set("Authorization", `Bearer ${member.token}`);
    expect(res.status).toBe(404);
  });
});
