import { describe, it, expect } from "vitest";
import request from "supertest";
import { createApp } from "../../app.js";
import { rawPrisma } from "../../shared/db-escape.js";
import { signAccess } from "../../shared/jwt.js";
import { createWithOwner } from "../tenants/repo.js";
import type { Role } from "@crm/shared-types";

const app = createApp();

async function seedAuthed(orgName: string, role: Role = "ADMIN") {
  const t = await rawPrisma().$transaction((tx) =>
    createWithOwner(tx, {
      orgName,
      email: `${orgName.toLowerCase()}@example.com`,
      password: "Aa1bcdefghij",
    }),
  );
  await rawPrisma().user.update({
    where: { id: t.userId },
    data: { isVerified: true, role },
  });
  return {
    tenantId: t.tenantId,
    userId: t.userId,
    token: signAccess({ sub: t.userId, tenantId: t.tenantId, role }),
  };
}

async function seedContact(tenantId: string, userId: string) {
  const c = await rawPrisma().contact.create({
    data: {
      tenantId,
      name: "Iso Contact",
      email: `iso-${tenantId}@example.com`,
      createdByUserId: userId,
    },
  });
  return c.id;
}

async function getStage(tenantId: string, name: string) {
  const s = await rawPrisma().dealStage.findFirst({ where: { tenantId, name } });
  return s!.id;
}

async function createDealOf(token: string, tenantId: string, userId: string) {
  const contactId = await seedContact(tenantId, userId);
  const stageId = await getStage(tenantId, "Qualified");
  const res = await request(app)
    .post("/deals")
    .set("Authorization", `Bearer ${token}`)
    .send({ title: "Iso", valueCents: 100, stageId, contactId });
  return res.body.data.id as string;
}

describe("Deals — cross-tenant isolation", () => {
  it("GET /deals/:id of another tenant → 404", async () => {
    const a = await seedAuthed("Alpha");
    const b = await seedAuthed("Bravo");
    const bDealId = await createDealOf(b.token, b.tenantId, b.userId);

    const res = await request(app)
      .get(`/deals/${bDealId}`)
      .set("Authorization", `Bearer ${a.token}`);
    expect(res.status).toBe(404);
  });

  it("PATCH /deals/:id of another tenant → 404", async () => {
    const a = await seedAuthed("Alpha");
    const b = await seedAuthed("Bravo");
    const bDealId = await createDealOf(b.token, b.tenantId, b.userId);

    const res = await request(app)
      .patch(`/deals/${bDealId}`)
      .set("Authorization", `Bearer ${a.token}`)
      .send({ title: "Hijacked" });
    expect(res.status).toBe(404);
  });

  it("DELETE /deals/:id of another tenant → 404", async () => {
    const a = await seedAuthed("Alpha");
    const b = await seedAuthed("Bravo");
    const bDealId = await createDealOf(b.token, b.tenantId, b.userId);

    const res = await request(app)
      .delete(`/deals/${bDealId}`)
      .set("Authorization", `Bearer ${a.token}`);
    expect(res.status).toBe(404);

    // Row still exists in B's tenant.
    const stillThere = await rawPrisma().deal.findFirst({ where: { id: bDealId } });
    expect(stillThere).not.toBeNull();
  });

  it("MEMBER cannot delete a deal — 403", async () => {
    const owner = await seedAuthed("Acme", "OWNER");
    const member = await rawPrisma().user.create({
      data: {
        tenantId: owner.tenantId,
        email: "member@acme.test",
        passwordHash: "x",
        role: "MEMBER",
        isVerified: true,
      },
    });
    const memberToken = signAccess({
      sub: member.id,
      tenantId: owner.tenantId,
      role: "MEMBER",
    });
    const dealId = await createDealOf(owner.token, owner.tenantId, owner.userId);

    const res = await request(app)
      .delete(`/deals/${dealId}`)
      .set("Authorization", `Bearer ${memberToken}`);
    expect(res.status).toBe(403);
  });
});
