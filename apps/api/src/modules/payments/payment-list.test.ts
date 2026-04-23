import { describe, it, expect } from "vitest";
import request from "supertest";
import { createApp } from "../../app.js";
import { rawPrisma } from "../../shared/db-escape.js";
import { signAccess } from "../../shared/jwt.js";
import { createWithOwner } from "../tenants/repo.js";

const app = createApp();

async function seedAuthed(orgName = "Acme") {
  const t = await rawPrisma().$transaction((tx) =>
    createWithOwner(tx, {
      orgName,
      email: `${orgName.toLowerCase()}@example.com`,
      password: "Aa1bcdefghij",
    }),
  );
  await rawPrisma().user.update({
    where: { id: t.userId },
    data: { isVerified: true },
  });
  await rawPrisma().tenant.update({
    where: { id: t.tenantId },
    data: { gstin: "27ABCDE1234F1Z5" },
  });
  return {
    tenantId: t.tenantId,
    userId: t.userId,
    token: signAccess({ sub: t.userId, tenantId: t.tenantId, role: "OWNER" }),
  };
}

const minimalBody = {
  customerSnapshot: { name: "Acme Customer", email: "billing@acme.test" },
  issueDate: "2026-04-22",
  currency: "INR",
  lines: [
    { description: "Annual plan", quantity: "1", unitPriceCents: 100_000, taxRatePercent: 18 },
  ],
};

async function createSentInvoice(token: string): Promise<string> {
  const res = await request(app)
    .post("/invoices")
    .set("Authorization", `Bearer ${token}`)
    .send(minimalBody);
  const id = res.body.data.id;
  await rawPrisma().invoice.update({ where: { id }, data: { status: "SENT" } });
  return id;
}

describe("GET /invoices/:id/payments", () => {
  it("returns payments in paidAt desc order", async () => {
    const { token } = await seedAuthed();
    const id = await createSentInvoice(token);

    for (const [paidAt, amount] of [
      ["2026-04-20T10:00:00.000Z", 100],
      ["2026-04-22T10:00:00.000Z", 200],
      ["2026-04-21T10:00:00.000Z", 150],
    ] as const) {
      await request(app)
        .post(`/invoices/${id}/payments`)
        .set("Authorization", `Bearer ${token}`)
        .send({ amountCents: amount, method: "CASH", paidAt });
    }

    const res = await request(app)
      .get(`/invoices/${id}/payments`)
      .set("Authorization", `Bearer ${token}`);
    expect(res.status).toBe(200);
    expect(res.body.data).toHaveLength(3);
    // newest first
    expect(res.body.data[0].paidAt).toBe("2026-04-22T10:00:00.000Z");
    expect(res.body.data[1].paidAt).toBe("2026-04-21T10:00:00.000Z");
    expect(res.body.data[2].paidAt).toBe("2026-04-20T10:00:00.000Z");
  });

  it("cross-tenant invoice → 404", async () => {
    const a = await seedAuthed("Alpha");
    const b = await seedAuthed("Bravo");
    const id = await createSentInvoice(b.token);

    const res = await request(app)
      .get(`/invoices/${id}/payments`)
      .set("Authorization", `Bearer ${a.token}`);
    expect(res.status).toBe(404);
  });
});
