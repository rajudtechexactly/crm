import { describe, it, expect } from "vitest";
import request from "supertest";
import { createApp } from "../../../app.js";
import { rawPrisma } from "../../../shared/db-escape.js";
import { createWithOwner } from "../../tenants/repo.js";
import { signAccess } from "../../../shared/jwt.js";

const app = createApp();

async function seedLead(): Promise<{
  tenantId: string;
  userId: string;
  token: string;
  leadId: string;
}> {
  const db = rawPrisma();
  const created = await db.$transaction((tx) =>
    createWithOwner(tx, {
      orgName: "Acme",
      email: "owner@example.com",
      password: "Aa1bcdefghij",
    }),
  );
  await db.user.update({
    where: { id: created.userId },
    data: { isVerified: true, role: "OWNER" },
  });
  const lead = await db.lead.create({
    data: {
      tenantId: created.tenantId,
      name: "Lead A",
      createdByUserId: created.userId,
    },
  });
  return {
    tenantId: created.tenantId,
    userId: created.userId,
    token: signAccess({
      sub: created.userId,
      tenantId: created.tenantId,
      role: "OWNER",
    }),
    leadId: lead.id,
  };
}

describe("POST /leads/:id/activities", () => {
  it("creates an activity tied to the lead with createdBy expanded", async () => {
    const { token, leadId, userId } = await seedLead();
    const res = await request(app)
      .post(`/leads/${leadId}/activities`)
      .set("Authorization", `Bearer ${token}`)
      .send({ type: "NOTE", body: "First touch — interested in annual plan." });
    expect(res.status).toBe(201);
    expect(res.body.data).toMatchObject({
      type: "NOTE",
      body: "First touch — interested in annual plan.",
      leadId,
      createdByUserId: userId,
      deletedAt: null,
    });
    expect(res.body.data.createdBy.id).toBe(userId);
  });

  it("400 VALIDATION_ERROR on bad type", async () => {
    const { token, leadId } = await seedLead();
    const res = await request(app)
      .post(`/leads/${leadId}/activities`)
      .set("Authorization", `Bearer ${token}`)
      .send({ type: "BOGUS", body: "x" });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("VALIDATION_ERROR");
  });

  it("400 VALIDATION_ERROR on empty body", async () => {
    const { token, leadId } = await seedLead();
    const res = await request(app)
      .post(`/leads/${leadId}/activities`)
      .set("Authorization", `Bearer ${token}`)
      .send({ type: "NOTE", body: "" });
    expect(res.status).toBe(400);
  });

  it("404 on cross-tenant leadId", async () => {
    await seedLead();
    // Build a second tenant + lead, try to add an activity from tenant A.
    const dbB = rawPrisma();
    const b = await dbB.$transaction((tx) =>
      createWithOwner(tx, {
        orgName: "Bravo",
        email: "owner-b@example.com",
        password: "Aa1bcdefghij",
      }),
    );
    const bsLead = await dbB.lead.create({
      data: { tenantId: b.tenantId, name: "B Lead", createdByUserId: b.userId },
    });
    const aToken = signAccess({
      sub: (await rawPrisma().user.findFirst({ where: { email: "owner@example.com" } }))!.id,
      tenantId: (await rawPrisma().tenant.findFirst({ where: { name: "Acme" } }))!.id,
      role: "OWNER",
    });
    const res = await request(app)
      .post(`/leads/${bsLead.id}/activities`)
      .set("Authorization", `Bearer ${aToken}`)
      .send({ type: "NOTE", body: "hi" });
    expect(res.status).toBe(404);
  });
});

describe("GET /leads/:id/activities", () => {
  it("returns activities ordered by occurredAt desc (newest first)", async () => {
    const { token, leadId } = await seedLead();
    // Insert in non-chronological order to prove the sort is by occurredAt.
    const post = (body: string, occurredAt: string) =>
      request(app)
        .post(`/leads/${leadId}/activities`)
        .set("Authorization", `Bearer ${token}`)
        .send({ type: "NOTE", body, occurredAt });

    await post("oldest", "2026-01-01T10:00:00.000Z");
    await post("newest", "2026-04-22T10:00:00.000Z");
    await post("middle", "2026-02-15T10:00:00.000Z");

    const res = await request(app)
      .get(`/leads/${leadId}/activities`)
      .set("Authorization", `Bearer ${token}`);
    expect(res.status).toBe(200);
    expect(res.body.data.map((a: { body: string }) => a.body)).toEqual([
      "newest",
      "middle",
      "oldest",
    ]);
  });

  it("returns [] for a lead with no activity", async () => {
    const { token, leadId } = await seedLead();
    const res = await request(app)
      .get(`/leads/${leadId}/activities`)
      .set("Authorization", `Bearer ${token}`);
    expect(res.status).toBe(200);
    expect(res.body.data).toEqual([]);
  });
});
