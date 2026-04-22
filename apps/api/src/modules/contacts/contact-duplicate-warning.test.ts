import { describe, it, expect } from "vitest";
import request from "supertest";
import { createApp } from "../../app.js";
import { rawPrisma } from "../../shared/db-escape.js";
import { createWithOwner } from "../tenants/repo.js";
import { signAccess } from "../../shared/jwt.js";

const app = createApp();

async function seedAuthed(): Promise<{
  tenantId: string;
  userId: string;
  token: string;
}> {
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
    data: { isVerified: true, role: "OWNER" },
  });
  const token = signAccess({
    sub: created.userId,
    tenantId: created.tenantId,
    role: "OWNER",
  });
  return { tenantId: created.tenantId, userId: created.userId, token };
}

describe("POST /contacts duplicate-email soft warning", () => {
  it("first create: 201; second with same email: 409 DUPLICATE_CONTACT_EMAIL with meta", async () => {
    const { token } = await seedAuthed();
    const first = await request(app)
      .post("/contacts")
      .set("Authorization", `Bearer ${token}`)
      .send({ name: "Priya Sharma", email: "dup@example.com" });
    expect(first.status).toBe(201);

    const dup = await request(app)
      .post("/contacts")
      .set("Authorization", `Bearer ${token}`)
      .send({ name: "Priya Other", email: "dup@example.com" });
    expect(dup.status).toBe(409);
    expect(dup.body.error.code).toBe("DUPLICATE_CONTACT_EMAIL");
    expect(dup.body.error.meta).toMatchObject({
      existingContactId: first.body.data.id,
      existingName: "Priya Sharma",
    });
  });

  it("?force=true bypasses the duplicate check and creates a second contact", async () => {
    const { token } = await seedAuthed();
    await request(app)
      .post("/contacts")
      .set("Authorization", `Bearer ${token}`)
      .send({ name: "Priya Sharma", email: "dup@example.com" });

    const forced = await request(app)
      .post("/contacts?force=true")
      .set("Authorization", `Bearer ${token}`)
      .send({ name: "Priya Other", email: "dup@example.com" });
    expect(forced.status).toBe(201);

    const all = await rawPrisma().contact.findMany({
      where: { email: "dup@example.com" },
    });
    expect(all).toHaveLength(2);
  });

  it("duplicate check is per-tenant — same email in tenant B does NOT trigger warning", async () => {
    const { token: tokenA } = await seedAuthed();
    await request(app)
      .post("/contacts")
      .set("Authorization", `Bearer ${tokenA}`)
      .send({ name: "Priya A", email: "shared@example.com" });

    // Seed a second tenant
    const dbB = rawPrisma();
    const b = await dbB.$transaction((tx) =>
      createWithOwner(tx, {
        orgName: "Bravo",
        email: "owner-b@example.com",
        password: "Aa1bcdefghij",
      }),
    );
    await dbB.user.update({
      where: { id: b.userId },
      data: { isVerified: true, role: "OWNER" },
    });
    const tokenB = signAccess({
      sub: b.userId,
      tenantId: b.tenantId,
      role: "OWNER",
    });

    const res = await request(app)
      .post("/contacts")
      .set("Authorization", `Bearer ${tokenB}`)
      .send({ name: "Priya B", email: "shared@example.com" });
    expect(res.status).toBe(201);
  });

  it("no email → no duplicate check", async () => {
    const { token } = await seedAuthed();
    const a = await request(app)
      .post("/contacts")
      .set("Authorization", `Bearer ${token}`)
      .send({ name: "Anon One" });
    const b = await request(app)
      .post("/contacts")
      .set("Authorization", `Bearer ${token}`)
      .send({ name: "Anon Two" });
    expect(a.status).toBe(201);
    expect(b.status).toBe(201);
  });
});
