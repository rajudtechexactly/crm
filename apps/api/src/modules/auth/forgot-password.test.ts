import { describe, it, expect } from "vitest";
import request from "supertest";
import { createApp } from "../../app.js";
import { prisma } from "../../shared/db.js";
import { createWithOwner } from "../tenants/repo.js";
import { drainEmailOutbox, memoryTransport } from "../../test/setup.js";

const app = createApp();

const seed = {
  orgName: "Acme Co",
  email: "owner@example.com",
  password: "Aa1bcdefghij",
};

async function seedUser(): Promise<void> {
  const db = prisma();
  const { userId } = await db.$transaction((tx) => createWithOwner(tx, seed));
  await db.user.update({ where: { id: userId }, data: { isVerified: true } });
}

describe("POST /auth/forgot-password", () => {
  it("issues token + sends email for known email", async () => {
    await seedUser();

    const res = await request(app)
      .post("/auth/forgot-password")
      .send({ email: seed.email });

    expect(res.status).toBe(204);

    const tokens = await prisma().passwordResetToken.findMany();
    expect(tokens).toHaveLength(1);
    expect(tokens[0]!.usedAt).toBeNull();

    // Outbox row exists; worker drain delivers it.
    await drainEmailOutbox();
    expect(memoryTransport.sent).toHaveLength(1);
    expect(memoryTransport.sent[0]!.template).toBe("reset-password");
    expect(memoryTransport.sent[0]!.to).toBe(seed.email);
  });

  it("returns 204 silently for unknown email (anti-enumeration)", async () => {
    const res = await request(app)
      .post("/auth/forgot-password")
      .send({ email: "nobody@example.com" });

    expect(res.status).toBe(204);
    expect(await prisma().passwordResetToken.count()).toBe(0);
    await drainEmailOutbox();
    expect(memoryTransport.sent).toHaveLength(0);
  });

  it("rejects invalid email payload with VALIDATION_ERROR", async () => {
    const res = await request(app)
      .post("/auth/forgot-password")
      .send({ email: "not-an-email" });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("VALIDATION_ERROR");
  });
});
