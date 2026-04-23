import { describe, it, expect } from "vitest";
import bcrypt from "bcryptjs";
import request from "supertest";
import { createApp } from "../../app.js";
import { rawPrisma } from "../../shared/db-escape.js";
import { signAdminAccess } from "../../shared/jwt.js";
import { createWithOwner } from "../tenants/repo.js";

const app = createApp();

async function seedAdminToken(): Promise<string> {
  const hash = await bcrypt.hash("Admin1!Pass", 10);
  const row = await rawPrisma().platformAdmin.create({
    data: { email: "p@example.com", passwordHash: hash },
  });
  return signAdminAccess(row.id);
}

async function seedTenant(): Promise<string> {
  const t = await rawPrisma().$transaction((tx) =>
    createWithOwner(tx, {
      orgName: "Acme",
      email: "owner@acme.test",
      password: "Aa1bcdefghij",
    }),
  );
  return t.tenantId;
}

describe("POST /admin/tenants/:id/suspend", () => {
  it("active tenant → 200 + suspendedAt set", async () => {
    const adminToken = await seedAdminToken();
    const tenantId = await seedTenant();

    const res = await request(app)
      .post(`/admin/tenants/${tenantId}/suspend`)
      .set("Authorization", `Bearer ${adminToken}`);
    expect(res.status).toBe(200);
    expect(res.body.data.suspendedAt).toEqual(expect.any(String));

    const row = await rawPrisma().tenant.findUnique({ where: { id: tenantId } });
    expect(row?.suspendedAt).not.toBeNull();
  });

  it("already-suspended → 409 TENANT_ALREADY_SUSPENDED", async () => {
    const adminToken = await seedAdminToken();
    const tenantId = await seedTenant();
    await rawPrisma().tenant.update({
      where: { id: tenantId },
      data: { suspendedAt: new Date() },
    });

    const res = await request(app)
      .post(`/admin/tenants/${tenantId}/suspend`)
      .set("Authorization", `Bearer ${adminToken}`);
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe("TENANT_ALREADY_SUSPENDED");
  });

  it("unknown tenant → 404", async () => {
    const adminToken = await seedAdminToken();
    const res = await request(app)
      .post("/admin/tenants/00000000-0000-0000-0000-000000000000/suspend")
      .set("Authorization", `Bearer ${adminToken}`);
    expect(res.status).toBe(404);
  });
});

describe("POST /admin/tenants/:id/reactivate", () => {
  it("suspended → 200 + suspendedAt cleared", async () => {
    const adminToken = await seedAdminToken();
    const tenantId = await seedTenant();
    await rawPrisma().tenant.update({
      where: { id: tenantId },
      data: { suspendedAt: new Date() },
    });

    const res = await request(app)
      .post(`/admin/tenants/${tenantId}/reactivate`)
      .set("Authorization", `Bearer ${adminToken}`);
    expect(res.status).toBe(200);
    expect(res.body.data.suspendedAt).toBeNull();

    const row = await rawPrisma().tenant.findUnique({ where: { id: tenantId } });
    expect(row?.suspendedAt).toBeNull();
  });

  it("not suspended → 409 TENANT_NOT_SUSPENDED", async () => {
    const adminToken = await seedAdminToken();
    const tenantId = await seedTenant();

    const res = await request(app)
      .post(`/admin/tenants/${tenantId}/reactivate`)
      .set("Authorization", `Bearer ${adminToken}`);
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe("TENANT_NOT_SUSPENDED");
  });
});
