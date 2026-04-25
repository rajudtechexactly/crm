import { describe, it, expect } from "vitest";
import bcrypt from "bcryptjs";
import request from "supertest";
import { createApp } from "../../app.js";
import { rawPrisma } from "../../shared/db-escape.js";
import { signAccess } from "../../shared/jwt.js";
import { createWithOwner } from "../tenants/repo.js";

const app = createApp();

async function seedTenant() {
  const t = await rawPrisma().$transaction((tx) =>
    createWithOwner(tx, {
      orgName: "Acme",
      email: "owner@acme.test",
      password: "Aa1bcdefghij",
    }),
  );
  await rawPrisma().user.update({
    where: { id: t.userId },
    data: { isVerified: true, role: "OWNER" },
  });
  const passwordHash = await bcrypt.hash("Aa1bcdefghij", 4);
  const admin = await rawPrisma().user.create({
    data: {
      tenantId: t.tenantId,
      email: "admin@acme.test",
      passwordHash,
      role: "ADMIN",
      isVerified: true,
    },
  });
  return {
    tenantId: t.tenantId,
    ownerId: t.userId,
    adminId: admin.id,
    ownerToken: signAccess({ sub: t.userId, tenantId: t.tenantId, role: "OWNER" }),
  };
}

async function seedAudit(
  tenantId: string,
  userId: string | null,
  opts: { action?: "UPDATED" | "SENT"; entityId?: string } = {},
) {
  const fakeId = opts.entityId ?? "00000000-0000-0000-0000-000000000001";
  return rawPrisma().auditLog.create({
    data: {
      tenantId,
      actorUserId: userId,
      actorRole: userId ? "OWNER" : null,
      action: opts.action ?? "UPDATED",
      entityType: "INVOICE",
      entityId: fakeId,
    },
  });
}

describe("AC2 — GET /audit-log filtering", () => {
  it("returns all rows for the tenant ordered by createdAt DESC", async () => {
    const { tenantId, ownerId, ownerToken } = await seedTenant();
    await seedAudit(tenantId, ownerId, { action: "UPDATED" });
    await new Promise((r) => setTimeout(r, 10));
    await seedAudit(tenantId, ownerId, { action: "SENT" });

    const res = await request(app)
      .get("/audit-log")
      .set("Authorization", `Bearer ${ownerToken}`);
    expect(res.status).toBe(200);
    const rows = res.body.data as Array<{ action: string }>;
    expect(rows).toHaveLength(2);
    expect(rows[0]!.action).toBe("SENT");
    expect(rows[1]!.action).toBe("UPDATED");
    expect(res.body.meta.total).toBe(2);
  });

  it("filter by actorUserId returns only that actor's entries", async () => {
    const { tenantId, ownerId, adminId, ownerToken } = await seedTenant();
    await seedAudit(tenantId, ownerId);
    await seedAudit(tenantId, adminId);
    await seedAudit(tenantId, adminId);

    const res = await request(app)
      .get(`/audit-log?actorUserId=${adminId}`)
      .set("Authorization", `Bearer ${ownerToken}`);
    expect(res.status).toBe(200);
    expect(res.body.meta.total).toBe(2);
    const rows = res.body.data as Array<{ actorUserId: string }>;
    expect(rows.every((r) => r.actorUserId === adminId)).toBe(true);
  });

  it("paginates: 30 rows, page=2&limit=10 returns the middle 10", async () => {
    const { tenantId, ownerId, ownerToken } = await seedTenant();
    for (let i = 0; i < 30; i++) {
      await rawPrisma().auditLog.create({
        data: {
          tenantId,
          actorUserId: ownerId,
          actorRole: "OWNER",
          action: "UPDATED",
          entityType: "INVOICE",
          entityId: "00000000-0000-0000-0000-000000000001",
        },
      });
    }
    const res = await request(app)
      .get("/audit-log?page=2&limit=10")
      .set("Authorization", `Bearer ${ownerToken}`);
    expect(res.status).toBe(200);
    expect(res.body.data).toHaveLength(10);
    expect(res.body.meta.total).toBe(30);
    expect(res.body.meta.page).toBe(2);
  });
});
