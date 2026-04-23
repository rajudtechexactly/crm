import { describe, it, expect } from "vitest";
import request from "supertest";
import { createApp } from "../../app.js";
import { rawPrisma } from "../../shared/db-escape.js";
import { createWithOwner } from "../tenants/repo.js";
import { signAccess } from "../../shared/jwt.js";

const app = createApp();

async function seedOwner(): Promise<{ userId: string; token: string }> {
  const db = rawPrisma();
  const created = await db.$transaction((tx) =>
    createWithOwner(tx, {
      orgName: "Acme",
      email: "owner@example.com",
      password: "Aa1bcdefghij",
    }),
  );
  await db.user.update({
    where: { id: created.userId },
    data: { isVerified: true },
  });
  return {
    userId: created.userId,
    token: signAccess({
      sub: created.userId,
      tenantId: created.tenantId,
      role: "OWNER",
    }),
  };
}

describe("PATCH /users/me", () => {
  it("updates the caller's name and reflects it in /auth/me", async () => {
    const { userId, token } = await seedOwner();

    const upd = await request(app)
      .patch("/users/me")
      .set("Authorization", `Bearer ${token}`)
      .send({ name: "Raju Debnath" });
    expect(upd.status).toBe(200);
    expect(upd.body.data).toMatchObject({ id: userId, name: "Raju Debnath" });

    const me = await request(app)
      .get("/auth/me")
      .set("Authorization", `Bearer ${token}`);
    expect(me.status).toBe(200);
    expect(me.body.data.user.name).toBe("Raju Debnath");
  });

  it("400 VALIDATION_ERROR when name is too short", async () => {
    const { token } = await seedOwner();
    const res = await request(app)
      .patch("/users/me")
      .set("Authorization", `Bearer ${token}`)
      .send({ name: "x" });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("VALIDATION_ERROR");
  });

  it("401 without bearer", async () => {
    const res = await request(app)
      .patch("/users/me")
      .send({ name: "Hacker" });
    expect(res.status).toBe(401);
  });
});
