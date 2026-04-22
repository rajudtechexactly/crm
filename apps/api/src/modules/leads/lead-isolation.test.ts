import { describe, it, expect } from "vitest";
import request from "supertest";
import { createApp } from "../../app.js";
import { rawPrisma } from "../../shared/db-escape.js";
import { createWithOwner } from "../tenants/repo.js";
import { signAccess } from "../../shared/jwt.js";

const app = createApp();

async function seedOwner(orgName: string): Promise<{
  tenantId: string;
  userId: string;
  token: string;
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

describe("Tenant isolation for /leads", () => {
  it("tenant A cannot read, update, delete, or assign tenant B's lead — 404 each", async () => {
    const a = await seedOwner("Alpha");
    const b = await seedOwner("Bravo");

    const bsLead = await rawPrisma().lead.create({
      data: { tenantId: b.tenantId, name: "B's lead", createdByUserId: b.userId },
    });

    const get = await request(app)
      .get(`/leads/${bsLead.id}`)
      .set("Authorization", `Bearer ${a.token}`);
    expect(get.status).toBe(404);

    const upd = await request(app)
      .patch(`/leads/${bsLead.id}`)
      .set("Authorization", `Bearer ${a.token}`)
      .send({ name: "hijacked" });
    expect(upd.status).toBe(404);

    const assign = await request(app)
      .patch(`/leads/${bsLead.id}/assign`)
      .set("Authorization", `Bearer ${a.token}`)
      .send({ assigneeId: a.userId });
    // Either 404 (lead not visible) or 422 (assignee from a different tenant); both
    // prove A cannot mutate B's row. We expect 404 because the existence check runs first.
    expect(assign.status).toBe(404);

    const del = await request(app)
      .delete(`/leads/${bsLead.id}`)
      .set("Authorization", `Bearer ${a.token}`);
    expect(del.status).toBe(404);

    const stillThere = await rawPrisma().lead.findUnique({
      where: { id: bsLead.id },
    });
    expect(stillThere?.name).toBe("B's lead");
  });

  it("list returns only the caller's tenant rows", async () => {
    const a = await seedOwner("Alpha");
    const b = await seedOwner("Bravo");
    await rawPrisma().lead.createMany({
      data: [
        { tenantId: a.tenantId, name: "A1", createdByUserId: a.userId },
        { tenantId: a.tenantId, name: "A2", createdByUserId: a.userId },
        { tenantId: b.tenantId, name: "B1", createdByUserId: b.userId },
      ],
    });

    const res = await request(app)
      .get("/leads")
      .set("Authorization", `Bearer ${a.token}`);
    expect(res.status).toBe(200);
    expect(res.body.meta.total).toBe(2);
    for (const r of res.body.data) {
      expect(r.tenantId).toBe(a.tenantId);
    }
  });
});
