import { describe, it, expect } from "vitest";
import request from "supertest";
import { createApp } from "../../app.js";
import { prisma } from "../../shared/db.js";
import { memoryEmail } from "../../test/setup.js";
import { hasRole } from "../../shared/rbac.js";

const app = createApp();

const validBody = {
  name: "Acme Owner",
  email: "owner@example.com",
  password: "Aa1bcdefghij",
  orgName: "Acme Co",
};

describe("POST /auth/signup", () => {
  it("creates tenant + user in one tx and sends verify email", async () => {
    const res = await request(app).post("/auth/signup").send(validBody);
    expect(res.status).toBe(201);
    expect(res.body.success).toBe(true);
    expect(res.body.data).toEqual({
      tenantId: expect.any(String),
      userId: expect.any(String),
    });

    const db = prisma();
    const tenants = await db.tenant.findMany();
    const users = await db.user.findMany();
    expect(tenants).toHaveLength(1);
    expect(users).toHaveLength(1);
    expect(users[0]!.role).toBe("OWNER");
    expect(hasRole(users[0]!.role, "ADMIN")).toBe(true);
    expect(users[0]!.isVerified).toBe(false);
    expect(users[0]!.tenantId).toBe(tenants[0]!.id);

    expect(memoryEmail.sent).toHaveLength(1);
    expect(memoryEmail.sent[0]!.template).toBe("verify-email");
    expect(memoryEmail.sent[0]!.to).toBe(validBody.email);
  });

  it("rolls back the transaction when email sending fails", async () => {
    memoryEmail.shouldFail = true;
    const res = await request(app).post("/auth/signup").send(validBody);
    expect(res.status).toBe(500);

    const db = prisma();
    expect(await db.tenant.count()).toBe(0);
    expect(await db.user.count()).toBe(0);
    expect(await db.emailVerificationToken.count()).toBe(0);
  });

  it("rejects duplicate email with 409 EMAIL_IN_USE", async () => {
    await request(app).post("/auth/signup").send(validBody).expect(201);
    const res = await request(app).post("/auth/signup").send(validBody);
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe("EMAIL_IN_USE");
  });

  it("rejects invalid email with VALIDATION_ERROR", async () => {
    const res = await request(app)
      .post("/auth/signup")
      .send({ ...validBody, email: "not-an-email" });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("VALIDATION_ERROR");
    expect(res.body.error.details.map((d: { field: string }) => d.field)).toContain(
      "email",
    );
  });

  it("rejects weak password", async () => {
    const res = await request(app)
      .post("/auth/signup")
      .send({ ...validBody, password: "short" });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("VALIDATION_ERROR");
  });
});
