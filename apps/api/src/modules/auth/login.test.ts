import { describe, it, expect } from "vitest";
import request from "supertest";
import { createApp } from "../../app.js";
import { prisma } from "../../shared/db.js";
import { createWithOwner } from "../tenants/repo.js";

const app = createApp();

const creds = {
  orgName: "Acme Co",
  email: "owner@example.com",
  password: "Aa1bcdefghij",
};

async function seedVerified(): Promise<void> {
  const db = prisma();
  const { userId } = await db.$transaction((tx) => createWithOwner(tx, creds));
  await db.user.update({ where: { id: userId }, data: { isVerified: true } });
}

describe("POST /auth/login", () => {
  it("returns access token + user on valid credentials", async () => {
    await seedVerified();

    const res = await request(app)
      .post("/auth/login")
      .send({ email: creds.email, password: creds.password });

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.data.accessToken).toEqual(expect.any(String));
    expect(res.body.data.user).toEqual({
      id: expect.any(String),
      email: creds.email,
      name: null,
      role: "OWNER",
      tenantId: expect.any(String),
    });
  });

  it("wrong pw and unknown email both return INVALID_CREDENTIALS (no enumeration)", async () => {
    await seedVerified();

    const wrongPw = await request(app)
      .post("/auth/login")
      .send({ email: creds.email, password: "WrongPassword123" });
    expect(wrongPw.status).toBe(401);
    expect(wrongPw.body.error.code).toBe("INVALID_CREDENTIALS");

    const unknown = await request(app)
      .post("/auth/login")
      .send({ email: "nobody@example.com", password: "Aa1bcdefghij" });
    expect(unknown.status).toBe(401);
    expect(unknown.body.error.code).toBe("INVALID_CREDENTIALS");

    expect(wrongPw.body.error.message).toBe(unknown.body.error.message);
  });

  it("unverified user is blocked with EMAIL_NOT_VERIFIED", async () => {
    const db = prisma();
    await db.$transaction((tx) => createWithOwner(tx, creds));

    const res = await request(app)
      .post("/auth/login")
      .send({ email: creds.email, password: creds.password });

    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe("EMAIL_NOT_VERIFIED");
  });

  it("rejects invalid payload with VALIDATION_ERROR", async () => {
    const res = await request(app)
      .post("/auth/login")
      .send({ email: "not-an-email", password: "" });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("VALIDATION_ERROR");
  });
});
