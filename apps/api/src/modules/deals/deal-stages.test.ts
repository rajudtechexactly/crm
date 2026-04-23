import { describe, it, expect } from "vitest";
import request from "supertest";
import { createApp } from "../../app.js";
import { rawPrisma } from "../../shared/db-escape.js";
import { signAccess } from "../../shared/jwt.js";
import { createWithOwner } from "../tenants/repo.js";

const app = createApp();

async function seedTenant(orgName: string): Promise<{ tenantId: string; token: string }> {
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
  return {
    tenantId: t.tenantId,
    token: signAccess({ sub: t.userId, tenantId: t.tenantId, role: "OWNER" }),
  };
}

describe("GET /deal-stages", () => {
  it("returns the seeded 6-stage default pipeline ordered by position", async () => {
    const { token } = await seedTenant("Acme");
    const res = await request(app)
      .get("/deal-stages")
      .set("Authorization", `Bearer ${token}`);
    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.data).toHaveLength(6);
    expect(res.body.data.map((s: { name: string }) => s.name)).toEqual([
      "Lead In",
      "Qualified",
      "Proposal",
      "Negotiation",
      "Won",
      "Lost",
    ]);
    // Probabilities 10/25/50/70/100/0
    expect(res.body.data.map((s: { probability: number }) => s.probability)).toEqual([
      10, 25, 50, 70, 100, 0,
    ]);
    const won = res.body.data.find((s: { name: string }) => s.name === "Won");
    expect(won.isWon).toBe(true);
    expect(won.isLost).toBe(false);
    const lost = res.body.data.find((s: { name: string }) => s.name === "Lost");
    expect(lost.isLost).toBe(true);
  });

  it("each tenant sees only its own stages (cross-tenant isolation)", async () => {
    const a = await seedTenant("Alpha");
    const b = await seedTenant("Bravo");

    const ra = await request(app).get("/deal-stages").set("Authorization", `Bearer ${a.token}`);
    const rb = await request(app).get("/deal-stages").set("Authorization", `Bearer ${b.token}`);
    expect(ra.body.data).toHaveLength(6);
    expect(rb.body.data).toHaveLength(6);
    const aIds = new Set(ra.body.data.map((s: { id: string }) => s.id));
    const bIds = new Set(rb.body.data.map((s: { id: string }) => s.id));
    for (const id of aIds) expect(bIds.has(id)).toBe(false);
  });
});
