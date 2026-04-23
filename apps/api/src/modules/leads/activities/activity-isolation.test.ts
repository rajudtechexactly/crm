import { describe, it, expect } from "vitest";
import request from "supertest";
import { createApp } from "../../../app.js";
import { rawPrisma } from "../../../shared/db-escape.js";
import { createWithOwner } from "../../tenants/repo.js";
import { signAccess } from "../../../shared/jwt.js";

const app = createApp();

async function seedOwner(orgName: string): Promise<{
  tenantId: string;
  userId: string;
  token: string;
  leadId: string;
}> {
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
  const lead = await db.lead.create({
    data: {
      tenantId: created.tenantId,
      name: `${orgName} lead`,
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

describe("Tenant isolation for /leads/:id/activities", () => {
  it("tenant A cannot list, create, or delete on tenant B's lead — 404 each", async () => {
    const a = await seedOwner("Alpha");
    const b = await seedOwner("Bravo");

    const bsActivity = await rawPrisma().leadActivity.create({
      data: {
        tenantId: b.tenantId,
        leadId: b.leadId,
        type: "NOTE",
        body: "B's note",
        createdByUserId: b.userId,
      },
    });

    const get = await request(app)
      .get(`/leads/${b.leadId}/activities`)
      .set("Authorization", `Bearer ${a.token}`);
    expect(get.status).toBe(404);

    const post = await request(app)
      .post(`/leads/${b.leadId}/activities`)
      .set("Authorization", `Bearer ${a.token}`)
      .send({ type: "NOTE", body: "hijacked" });
    expect(post.status).toBe(404);

    const del = await request(app)
      .delete(`/leads/${b.leadId}/activities/${bsActivity.id}`)
      .set("Authorization", `Bearer ${a.token}`);
    expect(del.status).toBe(404);

    const stillThere = await rawPrisma().leadActivity.findUnique({
      where: { id: bsActivity.id },
    });
    expect(stillThere?.deletedAt).toBeNull();
  });
});
