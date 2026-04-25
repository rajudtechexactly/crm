import { describe, it, expect } from "vitest";
import bcrypt from "bcryptjs";
import request from "supertest";
import { createApp } from "../../app.js";
import { rawPrisma } from "../../shared/db-escape.js";
import { signAccess } from "../../shared/jwt.js";
import { createWithOwner } from "../tenants/repo.js";

const app = createApp();

async function seedTenantWithMember() {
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
  const member = await rawPrisma().user.create({
    data: {
      tenantId: t.tenantId,
      email: "member@acme.test",
      passwordHash,
      role: "MEMBER",
      isVerified: true,
    },
  });
  return {
    tenantId: t.tenantId,
    memberToken: signAccess({
      sub: member.id,
      tenantId: t.tenantId,
      role: "MEMBER",
    }),
    ownerToken: signAccess({ sub: t.userId, tenantId: t.tenantId, role: "OWNER" }),
  };
}

describe("audit_log RBAC + tenant isolation", () => {
  it("MEMBER → 403 on GET /audit-log", async () => {
    const { memberToken } = await seedTenantWithMember();
    const res = await request(app)
      .get("/audit-log")
      .set("Authorization", `Bearer ${memberToken}`);
    expect(res.status).toBe(403);
  });

  it("MEMBER → 403 on GET /audit-log/users", async () => {
    const { memberToken } = await seedTenantWithMember();
    const res = await request(app)
      .get("/audit-log/users")
      .set("Authorization", `Bearer ${memberToken}`);
    expect(res.status).toBe(403);
  });

  it("cross-tenant: tenant A admin sees empty when only tenant B has audit rows", async () => {
    const a = await seedTenantWithMember();
    const b = await seedTenantWithMember();
    // Drop a row in tenant B's audit log.
    await rawPrisma().auditLog.create({
      data: {
        tenantId: b.tenantId,
        actorUserId: null,
        actorRole: null,
        action: "RECORDED",
        entityType: "PAYMENT",
        entityId: "00000000-0000-0000-0000-000000000001",
      },
    });

    const res = await request(app)
      .get("/audit-log")
      .set("Authorization", `Bearer ${a.ownerToken}`);
    expect(res.status).toBe(200);
    expect(res.body.data).toEqual([]);
    expect(res.body.meta.total).toBe(0);
  });
});
