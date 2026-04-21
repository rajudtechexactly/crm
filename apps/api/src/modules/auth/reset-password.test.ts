import { describe, it, expect } from "vitest";
import bcrypt from "bcryptjs";
import request from "supertest";
import crypto from "node:crypto";
import { createApp } from "../../app.js";
import { prisma } from "../../shared/db.js";
import { createWithOwner, sha256 } from "../tenants/repo.js";

const app = createApp();

const seed = {
  orgName: "Acme Co",
  email: "owner@example.com",
  password: "Aa1bcdefghij",
};

async function seedUserAndToken(opts?: {
  expiresAt?: Date;
  usedAt?: Date;
  raw?: string;
}): Promise<{ userId: string; raw: string }> {
  const db = prisma();
  const { userId } = await db.$transaction((tx) => createWithOwner(tx, seed));
  await db.user.update({ where: { id: userId }, data: { isVerified: true } });

  const raw = opts?.raw ?? crypto.randomBytes(32).toString("hex");
  await db.passwordResetToken.create({
    data: {
      userId,
      tokenHash: sha256(raw),
      expiresAt: opts?.expiresAt ?? new Date(Date.now() + 60 * 60 * 1000),
      usedAt: opts?.usedAt ?? null,
    },
  });

  return { userId, raw };
}

describe("POST /auth/reset-password", () => {
  it("valid token sets new bcrypt hash, marks token used, revokes siblings", async () => {
    const { userId, raw } = await seedUserAndToken();
    const db = prisma();

    // Add a sibling unused token
    const sibling = crypto.randomBytes(32).toString("hex");
    await db.passwordResetToken.create({
      data: {
        userId,
        tokenHash: sha256(sibling),
        expiresAt: new Date(Date.now() + 60 * 60 * 1000),
      },
    });

    const newPassword = "NewPass1abcdef";
    const res = await request(app)
      .post("/auth/reset-password")
      .send({ token: raw, password: newPassword });

    expect(res.status).toBe(200);
    expect(res.body.data.reset).toBe(true);

    const user = await db.user.findUnique({ where: { id: userId } });
    expect(await bcrypt.compare(newPassword, user!.passwordHash)).toBe(true);
    expect(await bcrypt.compare(seed.password, user!.passwordHash)).toBe(false);

    const tokens = await db.passwordResetToken.findMany();
    expect(tokens).toHaveLength(2);
    for (const t of tokens) {
      expect(t.usedAt).not.toBeNull();
    }
  });

  it("expired token returns 410 TOKEN_EXPIRED", async () => {
    const { raw } = await seedUserAndToken({
      expiresAt: new Date(Date.now() - 60_000),
    });
    const res = await request(app)
      .post("/auth/reset-password")
      .send({ token: raw, password: "NewPass1abcdef" });
    expect(res.status).toBe(410);
    expect(res.body.error.code).toBe("TOKEN_EXPIRED");
  });

  it("already-used token returns 410 TOKEN_ALREADY_USED", async () => {
    const { raw } = await seedUserAndToken({ usedAt: new Date() });
    const res = await request(app)
      .post("/auth/reset-password")
      .send({ token: raw, password: "NewPass1abcdef" });
    expect(res.status).toBe(410);
    expect(res.body.error.code).toBe("TOKEN_ALREADY_USED");
  });

  it("unknown token returns 410 TOKEN_INVALID", async () => {
    const res = await request(app)
      .post("/auth/reset-password")
      .send({ token: "deadbeef".repeat(8), password: "NewPass1abcdef" });
    expect(res.status).toBe(410);
    expect(res.body.error.code).toBe("TOKEN_INVALID");
  });

  it("rejects weak password with VALIDATION_ERROR", async () => {
    const { raw } = await seedUserAndToken();
    const res = await request(app)
      .post("/auth/reset-password")
      .send({ token: raw, password: "short" });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("VALIDATION_ERROR");
  });
});
