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
    data: { email: "p@example.com", passwordHash: hash, name: "P" },
  });
  return signAdminAccess(row.id);
}

async function seedTenant(orgName: string): Promise<string> {
  const t = await rawPrisma().$transaction((tx) =>
    createWithOwner(tx, {
      orgName,
      email: `${orgName.toLowerCase()}@example.com`,
      password: "Aa1bcdefghij",
    }),
  );
  return t.tenantId;
}

describe("GET /admin/tenants", () => {
  it("returns all tenants with userCount + total", async () => {
    const token = await seedAdminToken();
    await seedTenant("Acme");
    await seedTenant("Bravo");
    await seedTenant("Charlie");

    const res = await request(app)
      .get("/admin/tenants")
      .set("Authorization", `Bearer ${token}`);
    expect(res.status).toBe(200);
    expect(res.body.data.total).toBe(3);
    expect(res.body.data.items).toHaveLength(3);
    for (const item of res.body.data.items) {
      expect(item.userCount).toBe(1); // owner-only
      expect(item.suspendedAt).toBeNull();
      expect(item.lastActivityAt).toBeNull();
    }
  });

  it("paginates: pageSize=2 → 2 items, total=3", async () => {
    const token = await seedAdminToken();
    await seedTenant("Acme");
    await seedTenant("Bravo");
    await seedTenant("Charlie");

    const res = await request(app)
      .get("/admin/tenants?page=1&pageSize=2")
      .set("Authorization", `Bearer ${token}`);
    expect(res.status).toBe(200);
    expect(res.body.data.items).toHaveLength(2);
    expect(res.body.data.total).toBe(3);
    expect(res.body.data.pageSize).toBe(2);
  });

  it("filters by name with ?q=", async () => {
    const token = await seedAdminToken();
    await seedTenant("Acme");
    await seedTenant("Bravo");

    const res = await request(app)
      .get("/admin/tenants?q=acme")
      .set("Authorization", `Bearer ${token}`);
    expect(res.status).toBe(200);
    expect(res.body.data.items).toHaveLength(1);
    expect(res.body.data.items[0].name).toBe("Acme");
    expect(res.body.data.total).toBe(1);
  });

  it("no token → 401", async () => {
    const res = await request(app).get("/admin/tenants");
    expect(res.status).toBe(401);
  });
});
