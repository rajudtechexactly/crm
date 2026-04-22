import { describe, it, expect } from "vitest";
import request from "supertest";
import { createApp } from "../../app.js";
import { rawPrisma } from "../../shared/db-escape.js";
import { createWithOwner } from "../tenants/repo.js";
import { signAccess } from "../../shared/jwt.js";
import type { Role } from "@crm/shared-types";

const app = createApp();

async function seedTenantWithMember(orgName: string): Promise<{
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

describe("PATCH /leads/:id/assign", () => {
  it("OWNER/ADMIN can assign a lead to a tenant member", async () => {
    const t = await seedTenantWithMember("Alpha");
    const cre = await request(app)
      .post("/leads")
      .set("Authorization", `Bearer ${t.ownerToken}`)
      .send({ name: "Lead 1" });

    const res = await request(app)
      .patch(`/leads/${cre.body.data.id}/assign`)
      .set("Authorization", `Bearer ${t.ownerToken}`)
      .send({ assigneeId: t.memberId });

    expect(res.status).toBe(200);
    expect(res.body.data.assigneeId).toBe(t.memberId);
    expect(res.body.data.assignee.id).toBe(t.memberId);
  });

  it("MEMBER cannot assign — 403 FORBIDDEN", async () => {
    const t = await seedTenantWithMember("Alpha");
    const cre = await request(app)
      .post("/leads")
      .set("Authorization", `Bearer ${t.ownerToken}`)
      .send({ name: "Lead" });
    const res = await request(app)
      .patch(`/leads/${cre.body.data.id}/assign`)
      .set("Authorization", `Bearer ${t.memberToken}`)
      .send({ assigneeId: t.memberId });
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe("FORBIDDEN");
  });

  it("foreign-tenant assignee → 422 ASSIGNEE_NOT_IN_TENANT", async () => {
    const a = await seedTenantWithMember("Alpha");
    const b = await seedTenantWithMember("Bravo");
    const cre = await request(app)
      .post("/leads")
      .set("Authorization", `Bearer ${a.ownerToken}`)
      .send({ name: "Lead" });
    const res = await request(app)
      .patch(`/leads/${cre.body.data.id}/assign`)
      .set("Authorization", `Bearer ${a.ownerToken}`)
      .send({ assigneeId: b.memberId });
    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe("ASSIGNEE_NOT_IN_TENANT");
  });

  it("assigneeId=null unassigns the lead", async () => {
    const t = await seedTenantWithMember("Alpha");
    const cre = await request(app)
      .post("/leads")
      .set("Authorization", `Bearer ${t.ownerToken}`)
      .send({ name: "Lead", assigneeId: t.memberId });
    expect(cre.body.data.assigneeId).toBe(t.memberId);
    const res = await request(app)
      .patch(`/leads/${cre.body.data.id}/assign`)
      .set("Authorization", `Bearer ${t.ownerToken}`)
      .send({ assigneeId: null });
    expect(res.status).toBe(200);
    expect(res.body.data.assigneeId).toBeNull();
  });
});

describe("GET /leads?mine=true", () => {
  it("MEMBER sees only leads assigned to them", async () => {
    const t = await seedTenantWithMember("Alpha");
    await rawPrisma().lead.createMany({
      data: [
        { tenantId: t.tenantId, name: "Mine 1", assigneeId: t.memberId, createdByUserId: t.ownerId },
        { tenantId: t.tenantId, name: "Mine 2", assigneeId: t.memberId, createdByUserId: t.ownerId },
        { tenantId: t.tenantId, name: "Other", assigneeId: t.ownerId, createdByUserId: t.ownerId },
        { tenantId: t.tenantId, name: "None", assigneeId: null, createdByUserId: t.ownerId },
      ],
    });

    const res = await request(app)
      .get("/leads?mine=true")
      .set("Authorization", `Bearer ${t.memberToken}`);
    expect(res.status).toBe(200);
    expect(res.body.meta.total).toBe(2);
    for (const row of res.body.data) {
      expect(row.assigneeId).toBe(t.memberId);
    }
  });
});
