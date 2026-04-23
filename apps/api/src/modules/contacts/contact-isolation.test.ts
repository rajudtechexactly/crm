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

describe("Tenant isolation for /contacts", () => {
  it("tenant A cannot read, update, or delete tenant B's contact (404 each)", async () => {
    const a = await seedOwner("Alpha");
    const b = await seedOwner("Bravo");

    const bsContact = await rawPrisma().contact.create({
      data: { tenantId: b.tenantId, name: "B's Contact", createdByUserId: b.userId },
    });

    const get = await request(app)
      .get(`/contacts/${bsContact.id}`)
      .set("Authorization", `Bearer ${a.token}`);
    expect(get.status).toBe(404);

    const upd = await request(app)
      .patch(`/contacts/${bsContact.id}`)
      .set("Authorization", `Bearer ${a.token}`)
      .send({ name: "hijacked" });
    expect(upd.status).toBe(404);

    const del = await request(app)
      .delete(`/contacts/${bsContact.id}`)
      .set("Authorization", `Bearer ${a.token}`);
    expect(del.status).toBe(404);

    const stillThere = await rawPrisma().contact.findUnique({
      where: { id: bsContact.id },
    });
    expect(stillThere?.name).toBe("B's Contact");
  });

  it("list returns only the caller's tenant rows", async () => {
    const a = await seedOwner("Alpha");
    const b = await seedOwner("Bravo");
    await rawPrisma().contact.createMany({
      data: [
        { tenantId: a.tenantId, name: "A1", createdByUserId: a.userId },
        { tenantId: b.tenantId, name: "B1", createdByUserId: b.userId },
      ],
    });
    const res = await request(app)
      .get("/contacts")
      .set("Authorization", `Bearer ${a.token}`);
    expect(res.status).toBe(200);
    expect(res.body.meta.total).toBe(1);
    expect(res.body.data[0].name).toBe("A1");
  });
});
