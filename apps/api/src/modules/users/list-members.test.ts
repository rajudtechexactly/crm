import { describe, it, expect } from "vitest";
import request from "supertest";
import { createApp } from "../../app.js";
import { rawPrisma } from "../../shared/db-escape.js";
import { createWithOwner } from "../tenants/repo.js";
import { signAccess } from "../../shared/jwt.js";
import type { Role } from "@crm/shared-types";

const app = createApp();

async function seedTenantWithRoles(orgName: string): Promise<{
  tenantId: string;
  ownerId: string;
  ownerToken: string;
  memberId: string;
  memberToken: string;
}> {
  const db = rawPrisma();
  const owner = await db.$transaction((tx) =>
    createWithOwner(tx, {
      orgName,
      email: `${orgName.toLowerCase()}-owner@example.com`,
      password: "Aa1bcdefghij",
    }),
  );
  await db.user.update({
    where: { id: owner.userId },
    data: { isVerified: true, role: "OWNER" },
  });
  const member = await db.user.create({
    data: {
      tenantId: owner.tenantId,
      email: `${orgName.toLowerCase()}-member@example.com`,
      passwordHash: "x",
      role: "MEMBER",
      isVerified: true,
    },
  });
  return {
    tenantId: owner.tenantId,
    ownerId: owner.userId,
    ownerToken: signAccess({
      sub: owner.userId,
      tenantId: owner.tenantId,
      role: "OWNER",
    }),
    memberId: member.id,
    memberToken: signAccess({
      sub: member.id,
      tenantId: owner.tenantId,
      role: "MEMBER",
    }),
  };
}

describe("GET /users", () => {
  it("OWNER sees all tenant members", async () => {
    const t = await seedTenantWithRoles("Alpha");
    const res = await request(app)
      .get("/users")
      .set("Authorization", `Bearer ${t.ownerToken}`);
    expect(res.status).toBe(200);
    expect(res.body.data).toHaveLength(2);
    const ids = res.body.data.map((u: { id: string }) => u.id).sort();
    expect(ids).toEqual([t.ownerId, t.memberId].sort());
  });

  it("MEMBER sees only themselves", async () => {
    const t = await seedTenantWithRoles("Alpha");
    const res = await request(app)
      .get("/users")
      .set("Authorization", `Bearer ${t.memberToken}`);
    expect(res.status).toBe(200);
    expect(res.body.data).toHaveLength(1);
    expect(res.body.data[0].id).toBe(t.memberId);
  });

  it("never returns rows from other tenants", async () => {
    const a = await seedTenantWithRoles("Alpha");
    await seedTenantWithRoles("Bravo");
    const res = await request(app)
      .get("/users")
      .set("Authorization", `Bearer ${a.ownerToken}`);
    expect(res.status).toBe(200);
    for (const u of res.body.data as { email: string }[]) {
      expect(u.email).toContain("alpha");
    }
  });

  it("401 without bearer", async () => {
    const res = await request(app).get("/users");
    expect(res.status).toBe(401);
  });
});
