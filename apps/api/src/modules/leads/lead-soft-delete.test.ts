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
    ownerId: t.userId,
    ownerToken: signAccess({ sub: t.userId, tenantId: t.tenantId, role: "OWNER" }),
    memberId: member.id,
    memberToken: signAccess({ sub: member.id, tenantId: t.tenantId, role: "MEMBER" }),
  };
}

async function createLead(token: string, name: string): Promise<string> {
  const res = await request(app)
    .post("/leads")
    .set("Authorization", `Bearer ${token}`)
    .send({ name });
  if (res.status !== 201) throw new Error(`createLead failed: ${res.status}`);
  return res.body.data.id as string;
}

describe("Story 10.2 — soft delete + restore for leads", () => {
  it("AC1: DELETE soft-deletes; default GET /leads excludes the deleted lead", async () => {
    const { ownerToken } = await seedTenant();
    const id = await createLead(ownerToken, "Will be trashed");
    await createLead(ownerToken, "Stays visible");

    const beforeList = await request(app)
      .get("/leads")
      .set("Authorization", `Bearer ${ownerToken}`);
    expect(beforeList.body.meta.total).toBe(2);

    const del = await request(app)
      .delete(`/leads/${id}`)
      .set("Authorization", `Bearer ${ownerToken}`);
    expect(del.status).toBe(204);

    // Default list excludes the deleted lead.
    const afterList = await request(app)
      .get("/leads")
      .set("Authorization", `Bearer ${ownerToken}`);
    expect(afterList.body.meta.total).toBe(1);
    expect(
      (afterList.body.data as Array<{ id: string }>).find((r) => r.id === id),
    ).toBeUndefined();

    // Default detail also excludes — 404.
    const get = await request(app)
      .get(`/leads/${id}`)
      .set("Authorization", `Bearer ${ownerToken}`);
    expect(get.status).toBe(404);

    // Underlying row still exists in the DB with deletedAt set.
    const rawRow = await rawPrisma().lead.findUnique({ where: { id } });
    expect(rawRow!.deletedAt).not.toBeNull();
    expect(rawRow!.deletedByUserId).not.toBeNull();
  });

  it("AC2: GET /leads?includeDeleted=true (ADMIN+) surfaces deleted; restore round-trip", async () => {
    const { ownerToken } = await seedTenant();
    const id = await createLead(ownerToken, "Trash me");
    await request(app)
      .delete(`/leads/${id}`)
      .set("Authorization", `Bearer ${ownerToken}`);

    // Trash list shows the deleted lead.
    const trash = await request(app)
      .get("/leads?includeDeleted=true")
      .set("Authorization", `Bearer ${ownerToken}`);
    expect(trash.status).toBe(200);
    const deleted = (trash.body.data as Array<{ id: string; deletedAt: string | null }>)
      .find((r) => r.id === id);
    expect(deleted).toBeDefined();
    expect(deleted!.deletedAt).not.toBeNull();

    // Restore.
    const restored = await request(app)
      .post(`/leads/${id}/restore`)
      .set("Authorization", `Bearer ${ownerToken}`);
    expect(restored.status).toBe(200);
    expect(restored.body.data.deletedAt).toBeNull();

    // Default list shows the lead again.
    const afterList = await request(app)
      .get("/leads")
      .set("Authorization", `Bearer ${ownerToken}`);
    expect(
      (afterList.body.data as Array<{ id: string }>).find((r) => r.id === id),
    ).toBeDefined();
  });

  it("restore is idempotent — restoring a non-deleted lead returns the row unchanged", async () => {
    const { ownerToken } = await seedTenant();
    const id = await createLead(ownerToken, "Already alive");

    const r1 = await request(app)
      .post(`/leads/${id}/restore`)
      .set("Authorization", `Bearer ${ownerToken}`);
    expect(r1.status).toBe(200);
    expect(r1.body.data.deletedAt).toBeNull();
  });

  it("restore as MEMBER → 403 (ADMIN+ only)", async () => {
    const { ownerToken, memberToken } = await seedTenant();
    const id = await createLead(ownerToken, "Trash me");
    await request(app)
      .delete(`/leads/${id}`)
      .set("Authorization", `Bearer ${ownerToken}`);

    const res = await request(app)
      .post(`/leads/${id}/restore`)
      .set("Authorization", `Bearer ${memberToken}`);
    expect(res.status).toBe(403);
  });

  it("MEMBER passing ?includeDeleted=true → 403 INCLUDE_DELETED_FORBIDDEN (no silent-ignore)", async () => {
    const { memberToken } = await seedTenant();
    const res = await request(app)
      .get("/leads?includeDeleted=true")
      .set("Authorization", `Bearer ${memberToken}`);
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe("INCLUDE_DELETED_FORBIDDEN");
  });
});
