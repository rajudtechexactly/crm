import { describe, it, expect } from "vitest";
import bcrypt from "bcryptjs";
import request from "supertest";
import { createApp } from "../../app.js";
import { rawPrisma } from "../../shared/db-escape.js";
import { signAccess, signAdminAccess } from "../../shared/jwt.js";
import { createWithOwner } from "../tenants/repo.js";

const app = createApp();

async function seedAdminToken(): Promise<string> {
  const hash = await bcrypt.hash("Admin1!Pass", 10);
  const row = await rawPrisma().platformAdmin.create({
    data: { email: "p@example.com", passwordHash: hash },
  });
  return signAdminAccess(row.id);
}

describe("GET /admin/tenants/:id", () => {
  it("returns user list + invoiceCount + leadCount", async () => {
    const adminToken = await seedAdminToken();
    const t = await rawPrisma().$transaction((tx) =>
      createWithOwner(tx, {
        orgName: "Acme",
        email: "owner@acme.test",
        password: "Aa1bcdefghij",
      }),
    );
    // Add a second user.
    await rawPrisma().user.create({
      data: {
        tenantId: t.tenantId,
        email: "member@acme.test",
        passwordHash: "x",
        role: "MEMBER",
        isVerified: true,
      },
    });
    // Seed 2 leads + 3 invoices via the tenant's auth.
    const ownerToken = signAccess({
      sub: t.userId,
      tenantId: t.tenantId,
      role: "OWNER",
    });
    await rawPrisma().user.update({
      where: { id: t.userId },
      data: { isVerified: true },
    });
    // GSTIN needed for invoice issue (see resolveTenantStateCode in
    // invoices/service.ts — invoice create otherwise 422 TENANT_STATE_REQUIRED).
    await rawPrisma().tenant.update({
      where: { id: t.tenantId },
      data: { gstin: "27ABCDE1234F1Z5" },
    });
    for (const name of ["L1", "L2"]) {
      const r = await request(app)
        .post("/leads")
        .set("Authorization", `Bearer ${ownerToken}`)
        .send({ name, email: `${name.toLowerCase()}@x.test` });
      expect(r.status).toBe(201);
    }
    for (let i = 0; i < 3; i++) {
      const r = await request(app)
        .post("/invoices")
        .set("Authorization", `Bearer ${ownerToken}`)
        .send({
          customerSnapshot: { name: "C", email: "c@x.test" },
          issueDate: "2026-04-22",
          currency: "INR",
          lines: [
            { description: "x", quantity: "1", unitPriceCents: 1000, taxRatePercent: 18 },
          ],
        });
      expect(r.status).toBe(201);
    }

    const res = await request(app)
      .get(`/admin/tenants/${t.tenantId}`)
      .set("Authorization", `Bearer ${adminToken}`);
    expect(res.status).toBe(200);
    expect(res.body.data.id).toBe(t.tenantId);
    expect(res.body.data.userCount).toBe(2);
    expect(res.body.data.invoiceCount).toBe(3);
    expect(res.body.data.leadCount).toBe(2);
    expect(res.body.data.users).toHaveLength(2);
    expect(res.body.data.users[0]).toEqual({
      id: expect.any(String),
      email: expect.any(String),
      name: null,
      role: expect.stringMatching(/OWNER|MEMBER/),
      isVerified: true,
      createdAt: expect.any(String),
    });
    expect(res.body.data.lastActivityAt).not.toBeNull();
  });

  it("404 on unknown tenant", async () => {
    const adminToken = await seedAdminToken();
    const res = await request(app)
      .get("/admin/tenants/00000000-0000-0000-0000-000000000000")
      .set("Authorization", `Bearer ${adminToken}`);
    expect(res.status).toBe(404);
  });

  it("tenant token → 403 PLATFORM_ADMIN_REQUIRED", async () => {
    const t = await rawPrisma().$transaction((tx) =>
      createWithOwner(tx, {
        orgName: "Acme",
        email: "owner@acme.test",
        password: "Aa1bcdefghij",
      }),
    );
    const tenantToken = signAccess({
      sub: t.userId,
      tenantId: t.tenantId,
      role: "OWNER",
    });
    const res = await request(app)
      .get(`/admin/tenants/${t.tenantId}`)
      .set("Authorization", `Bearer ${tenantToken}`);
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe("PLATFORM_ADMIN_REQUIRED");
  });
});
