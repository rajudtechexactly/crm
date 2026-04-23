import { describe, it, expect } from "vitest";
import bcrypt from "bcryptjs";
import request from "supertest";
import { createApp } from "../../app.js";
import { rawPrisma } from "../../shared/db-escape.js";
import { signAccess, signAdminAccess } from "../../shared/jwt.js";
import { createWithOwner } from "../tenants/repo.js";

const app = createApp();

const adminCreds = {
  email: "platform@example.com",
  password: "Platform1!Pass",
};

async function seedAdmin(active = true): Promise<string> {
  const hash = await bcrypt.hash(adminCreds.password, 10);
  const row = await rawPrisma().platformAdmin.create({
    data: {
      email: adminCreds.email,
      passwordHash: hash,
      name: "Platform Admin",
      isActive: active,
    },
  });
  return row.id;
}

describe("POST /admin/auth/login", () => {
  it("valid creds → 200 + token + admin", async () => {
    const id = await seedAdmin();
    const res = await request(app).post("/admin/auth/login").send(adminCreds);
    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.data.accessToken).toEqual(expect.any(String));
    expect(res.body.data.admin).toEqual({
      id,
      email: adminCreds.email,
      name: "Platform Admin",
    });
  });

  it("wrong password → 401 INVALID_CREDENTIALS", async () => {
    await seedAdmin();
    const res = await request(app)
      .post("/admin/auth/login")
      .send({ email: adminCreds.email, password: "Wrong1!Pass" });
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe("INVALID_CREDENTIALS");
  });

  it("unknown email → 401 INVALID_CREDENTIALS (no enumeration)", async () => {
    await seedAdmin();
    const res = await request(app)
      .post("/admin/auth/login")
      .send({ email: "nobody@example.com", password: "Whatever1!" });
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe("INVALID_CREDENTIALS");
  });

  it("deactivated admin → 403 ADMIN_DEACTIVATED", async () => {
    await seedAdmin(false);
    const res = await request(app).post("/admin/auth/login").send(adminCreds);
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe("ADMIN_DEACTIVATED");
  });
});

describe("GET /admin/auth/me", () => {
  it("platform token → 200 + admin payload", async () => {
    const id = await seedAdmin();
    const token = signAdminAccess(id);
    const res = await request(app)
      .get("/admin/auth/me")
      .set("Authorization", `Bearer ${token}`);
    expect(res.status).toBe(200);
    expect(res.body.data.admin.email).toBe(adminCreds.email);
  });

  it("no token → 401 UNAUTHORIZED", async () => {
    const res = await request(app).get("/admin/auth/me");
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe("UNAUTHORIZED");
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
      .get("/admin/auth/me")
      .set("Authorization", `Bearer ${tenantToken}`);
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe("PLATFORM_ADMIN_REQUIRED");
  });
});
