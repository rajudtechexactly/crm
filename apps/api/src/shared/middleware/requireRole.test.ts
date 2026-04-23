import { describe, it, expect } from "vitest";
import request from "supertest";
import { createApp } from "../../app.js";
import { prisma } from "../../shared/db.js";
import { createWithOwner } from "../../modules/tenants/repo.js";
import { signAccess } from "../jwt.js";
import type { Role } from "../rbac.js";

const app = createApp();

const seed = {
  orgName: "Acme Co",
  email: "owner@example.com",
  password: "Aa1bcdefghij",
};

async function seedUser(role: Role = "OWNER"): Promise<{
  userId: string;
  tenantId: string;
  token: string;
}> {
  const db = prisma();
  const created = await db.$transaction((tx) => createWithOwner(tx, seed));
  await db.user.update({
    where: { id: created.userId },
    data: { isVerified: true, role },
  });
  const token = signAccess({
    sub: created.userId,
    tenantId: created.tenantId,
    role,
  });
  return { userId: created.userId, tenantId: created.tenantId, token };
}

describe("GET /admin/ping (requireAuth + requireRole('ADMIN'))", () => {
  it("OWNER → 200", async () => {
    const { token } = await seedUser("OWNER");
    const res = await request(app)
      .get("/admin/ping")
      .set("Authorization", `Bearer ${token}`);
    expect(res.status).toBe(200);
    expect(res.body.data.pong).toBe(true);
    expect(res.body.data.as.role).toBe("OWNER");
  });

  it("ADMIN → 200", async () => {
    const { token } = await seedUser("ADMIN");
    const res = await request(app)
      .get("/admin/ping")
      .set("Authorization", `Bearer ${token}`);
    expect(res.status).toBe(200);
  });

  it("MEMBER → 403 FORBIDDEN", async () => {
    const { token } = await seedUser("MEMBER");
    const res = await request(app)
      .get("/admin/ping")
      .set("Authorization", `Bearer ${token}`);
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe("FORBIDDEN");
  });

  it("unauthenticated → 401 UNAUTHORIZED", async () => {
    const res = await request(app).get("/admin/ping");
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe("UNAUTHORIZED");
  });

  it("invalid token → 401 UNAUTHORIZED", async () => {
    const res = await request(app)
      .get("/admin/ping")
      .set("Authorization", "Bearer not-a-real-token");
    expect(res.status).toBe(401);
  });
});

describe("GET /auth/me", () => {
  it("returns the current user for a valid bearer", async () => {
    const { userId, token } = await seedUser("OWNER");
    const res = await request(app)
      .get("/auth/me")
      .set("Authorization", `Bearer ${token}`);
    expect(res.status).toBe(200);
    expect(res.body.data.user).toEqual({
      id: userId,
      email: seed.email,
      name: null,
      role: "OWNER",
      tenantId: expect.any(String),
    });
  });

  it("401 without a token", async () => {
    const res = await request(app).get("/auth/me");
    expect(res.status).toBe(401);
  });
});
