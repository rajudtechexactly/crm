import { describe, it, expect } from "vitest";
import request from "supertest";
import { createApp } from "../../../app.js";
import { rawPrisma } from "../../../shared/db-escape.js";
import { createWithOwner } from "../../tenants/repo.js";
import { signAccess } from "../../../shared/jwt.js";

const app = createApp();

async function seedTenantWithMember(): Promise<{
  tenantId: string;
  ownerId: string;
  ownerToken: string;
  memberId: string;
  memberToken: string;
  otherMemberId: string;
  otherMemberToken: string;
  leadId: string;
}> {
  const db = rawPrisma();
  const owner = await db.$transaction((tx) =>
    createWithOwner(tx, {
      orgName: "Acme",
      email: "owner@example.com",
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
      email: "m1@example.com",
      passwordHash: "x",
      role: "MEMBER",
      isVerified: true,
    },
  });
  const other = await db.user.create({
    data: {
      tenantId: owner.tenantId,
      email: "m2@example.com",
      passwordHash: "x",
      role: "MEMBER",
      isVerified: true,
    },
  });
  const lead = await db.lead.create({
    data: {
      tenantId: owner.tenantId,
      name: "Lead",
      createdByUserId: owner.userId,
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
    otherMemberId: other.id,
    otherMemberToken: signAccess({
      sub: other.id,
      tenantId: owner.tenantId,
      role: "MEMBER",
    }),
    leadId: lead.id,
  };
}

describe("DELETE /leads/:id/activities/:activityId (soft delete)", () => {
  it("MEMBER can delete their own activity; row hidden from default list", async () => {
    const t = await seedTenantWithMember();
    const cre = await request(app)
      .post(`/leads/${t.leadId}/activities`)
      .set("Authorization", `Bearer ${t.memberToken}`)
      .send({ type: "NOTE", body: "Mine to delete" });
    const id = cre.body.data.id;

    const del = await request(app)
      .delete(`/leads/${t.leadId}/activities/${id}`)
      .set("Authorization", `Bearer ${t.memberToken}`);
    expect(del.status).toBe(200);
    expect(del.body.data.deletedAt).not.toBeNull();
    expect(del.body.data.deletedByUserId).toBe(t.memberId);

    const list = await request(app)
      .get(`/leads/${t.leadId}/activities`)
      .set("Authorization", `Bearer ${t.memberToken}`);
    expect(list.body.data).toHaveLength(0);
  });

  it("MEMBER trying to delete another's activity → 403 CANNOT_DELETE_OTHERS_ACTIVITY", async () => {
    const t = await seedTenantWithMember();
    const cre = await request(app)
      .post(`/leads/${t.leadId}/activities`)
      .set("Authorization", `Bearer ${t.memberToken}`)
      .send({ type: "NOTE", body: "Hands off" });
    const id = cre.body.data.id;

    const res = await request(app)
      .delete(`/leads/${t.leadId}/activities/${id}`)
      .set("Authorization", `Bearer ${t.otherMemberToken}`);
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe("CANNOT_DELETE_OTHERS_ACTIVITY");
  });

  it("ADMIN+ can delete anyone's activity", async () => {
    const t = await seedTenantWithMember();
    const cre = await request(app)
      .post(`/leads/${t.leadId}/activities`)
      .set("Authorization", `Bearer ${t.memberToken}`)
      .send({ type: "NOTE", body: "Admin can wipe" });
    const id = cre.body.data.id;
    const res = await request(app)
      .delete(`/leads/${t.leadId}/activities/${id}`)
      .set("Authorization", `Bearer ${t.ownerToken}`);
    expect(res.status).toBe(200);
    expect(res.body.data.deletedByUserId).toBe(t.ownerId);
  });

  it("ADMIN ?includeDeleted=true returns soft-deleted rows with deletedAt + deletedBy populated", async () => {
    const t = await seedTenantWithMember();
    const cre = await request(app)
      .post(`/leads/${t.leadId}/activities`)
      .set("Authorization", `Bearer ${t.memberToken}`)
      .send({ type: "NOTE", body: "Visible to admin only" });
    await request(app)
      .delete(`/leads/${t.leadId}/activities/${cre.body.data.id}`)
      .set("Authorization", `Bearer ${t.ownerToken}`);

    const adminWithFlag = await request(app)
      .get(`/leads/${t.leadId}/activities?includeDeleted=true`)
      .set("Authorization", `Bearer ${t.ownerToken}`);
    expect(adminWithFlag.body.data).toHaveLength(1);
    expect(adminWithFlag.body.data[0].deletedAt).not.toBeNull();
    expect(adminWithFlag.body.data[0].deletedBy.id).toBe(t.ownerId);

    const adminNoFlag = await request(app)
      .get(`/leads/${t.leadId}/activities`)
      .set("Authorization", `Bearer ${t.ownerToken}`);
    expect(adminNoFlag.body.data).toHaveLength(0);
  });

  it("MEMBER ?includeDeleted=true is ignored — soft-deleted rows stay hidden", async () => {
    const t = await seedTenantWithMember();
    const cre = await request(app)
      .post(`/leads/${t.leadId}/activities`)
      .set("Authorization", `Bearer ${t.memberToken}`)
      .send({ type: "NOTE", body: "Hidden from member" });
    await request(app)
      .delete(`/leads/${t.leadId}/activities/${cre.body.data.id}`)
      .set("Authorization", `Bearer ${t.ownerToken}`);

    const list = await request(app)
      .get(`/leads/${t.leadId}/activities?includeDeleted=true`)
      .set("Authorization", `Bearer ${t.memberToken}`);
    expect(list.body.data).toHaveLength(0);
  });
});
