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
  await db.tenant.update({
    where: { id: created.tenantId },
    data: { gstin: "27ABCDE1234F1Z5" },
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

describe("Tenant isolation for /invoices", () => {
  it("tenant A cannot read, update, or delete tenant B's invoice — 404 each", async () => {
    const a = await seedOwner("Alpha");
    const b = await seedOwner("Bravo");

    const cre = await request(app)
      .post("/invoices")
      .set("Authorization", `Bearer ${b.token}`)
      .send({
        customerSnapshot: { name: "B's customer" },
        issueDate: "2026-04-22",
        currency: "INR",
        lines: [{ description: "x", quantity: "1", unitPriceCents: 1000, taxRatePercent: 0 }],
      });
    expect(cre.status).toBe(201);
    const bsId = cre.body.data.id;

    const get = await request(app)
      .get(`/invoices/${bsId}`)
      .set("Authorization", `Bearer ${a.token}`);
    expect(get.status).toBe(404);

    const upd = await request(app)
      .patch(`/invoices/${bsId}`)
      .set("Authorization", `Bearer ${a.token}`)
      .send({ notes: "hijacked" });
    expect(upd.status).toBe(404);

    const del = await request(app)
      .delete(`/invoices/${bsId}`)
      .set("Authorization", `Bearer ${a.token}`);
    expect(del.status).toBe(404);

    const stillThere = await rawPrisma().invoice.findUnique({ where: { id: bsId } });
    expect(stillThere).not.toBeNull();
  });

  it("list returns only the caller's tenant rows", async () => {
    const a = await seedOwner("Alpha");
    const b = await seedOwner("Bravo");
    const body = (name: string) => ({
      customerSnapshot: { name },
      issueDate: "2026-04-22",
      currency: "INR",
      lines: [{ description: "x", quantity: "1", unitPriceCents: 1000, taxRatePercent: 0 }],
    });
    await request(app)
      .post("/invoices")
      .set("Authorization", `Bearer ${a.token}`)
      .send(body("A"));
    await request(app)
      .post("/invoices")
      .set("Authorization", `Bearer ${b.token}`)
      .send(body("B"));

    const res = await request(app)
      .get("/invoices")
      .set("Authorization", `Bearer ${a.token}`);
    expect(res.status).toBe(200);
    expect(res.body.meta.total).toBe(1);
    expect(res.body.data[0].customerSnapshot.name).toBe("A");
  });
});
