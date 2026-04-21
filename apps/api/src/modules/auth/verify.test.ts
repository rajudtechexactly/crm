import { describe, it, expect } from "vitest";
import request from "supertest";
import { createApp } from "../../app.js";
import { prisma } from "../../shared/db.js";
import { createWithOwner } from "../tenants/repo.js";

const app = createApp();

async function seedUnverified(overrides?: { expiresAt?: Date; usedAt?: Date }) {
  const db = prisma();
  const result = await db.$transaction((tx) =>
    createWithOwner(tx, {
      orgName: "Acme Co",
      email: "owner@example.com",
      password: "Aa1bcdefghij",
    }),
  );

  if (overrides?.expiresAt || overrides?.usedAt) {
    await db.emailVerificationToken.updateMany({
      where: { userId: result.userId },
      data: {
        ...(overrides.expiresAt ? { expiresAt: overrides.expiresAt } : {}),
        ...(overrides.usedAt ? { usedAt: overrides.usedAt } : {}),
      },
    });
  }

  return result;
}

describe("GET /auth/verify", () => {
  it("activates user on valid token", async () => {
    const seeded = await seedUnverified();
    const res = await request(app).get("/auth/verify").query({ token: seeded.rawToken });
    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.data.verified).toBe(true);

    const db = prisma();
    const user = await db.user.findUnique({ where: { id: seeded.userId } });
    expect(user?.isVerified).toBe(true);
    const tokens = await db.emailVerificationToken.findMany({
      where: { userId: seeded.userId },
    });
    expect(tokens[0]!.usedAt).not.toBeNull();
  });

  it("rejects expired token with 410 TOKEN_EXPIRED", async () => {
    const seeded = await seedUnverified({
      expiresAt: new Date(Date.now() - 60_000),
    });
    const res = await request(app).get("/auth/verify").query({ token: seeded.rawToken });
    expect(res.status).toBe(410);
    expect(res.body.error.code).toBe("TOKEN_EXPIRED");

    const db = prisma();
    const user = await db.user.findUnique({ where: { id: seeded.userId } });
    expect(user?.isVerified).toBe(false);
  });

  it("rejects already-used token with 410 TOKEN_ALREADY_USED", async () => {
    const seeded = await seedUnverified({ usedAt: new Date() });
    const res = await request(app).get("/auth/verify").query({ token: seeded.rawToken });
    expect(res.status).toBe(410);
    expect(res.body.error.code).toBe("TOKEN_ALREADY_USED");
  });

  it("rejects unknown token with 400 TOKEN_INVALID", async () => {
    const res = await request(app)
      .get("/auth/verify")
      .query({ token: "deadbeef".repeat(8) });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("TOKEN_INVALID");
  });

  it("rejects missing/short token with VALIDATION_ERROR", async () => {
    const res = await request(app).get("/auth/verify").query({ token: "short" });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("VALIDATION_ERROR");
  });
});
