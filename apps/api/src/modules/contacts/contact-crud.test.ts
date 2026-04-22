import { describe, it, expect } from "vitest";
import request from "supertest";
import { createApp } from "../../app.js";
import { rawPrisma } from "../../shared/db-escape.js";
import { createWithOwner } from "../tenants/repo.js";
import { signAccess } from "../../shared/jwt.js";
import type { Role } from "@crm/shared-types";

const app = createApp();

async function seedAuthed(
  role: Role = "OWNER",
  orgName = "Acme",
): Promise<{ tenantId: string; userId: string; token: string }> {
  const db = rawPrisma();
  const created = await db.$transaction((tx) =>
    createWithOwner(tx, {
      orgName,
      email: `${orgName.toLowerCase()}-owner@example.com`,
      password: "Aa1bcdefghij",
    }),
  );
  await db.user.update({
    where: { id: created.userId },
    data: { isVerified: true, role },
  });
  const token = signAccess({
    sub: created.userId,
    tenantId: created.tenantId,
    role,
  });
  return { tenantId: created.tenantId, userId: created.userId, token };
}

describe("POST /contacts", () => {
  it("creates a contact tied to the caller's tenant", async () => {
    const { tenantId, token } = await seedAuthed("OWNER");
    const res = await request(app)
      .post("/contacts")
      .set("Authorization", `Bearer ${token}`)
      .send({
        name: "Priya Sharma",
        email: "priya@example.com",
        phone: "+91 90000 11111",
        company: "Acme Pvt Ltd",
      });
    expect(res.status).toBe(201);
    expect(res.body.data).toMatchObject({
      tenantId,
      name: "Priya Sharma",
      email: "priya@example.com",
    });
  });

  it("400 VALIDATION_ERROR when name missing", async () => {
    const { token } = await seedAuthed("OWNER");
    const res = await request(app)
      .post("/contacts")
      .set("Authorization", `Bearer ${token}`)
      .send({ email: "noname@example.com" });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("VALIDATION_ERROR");
  });
});

describe("GET /contacts", () => {
  it("paginates and searches by ?q across name/email/phone", async () => {
    const { tenantId, userId, token } = await seedAuthed("OWNER");
    await rawPrisma().contact.createMany({
      data: [
        { tenantId, name: "Priya Sharma", email: "priya@example.com", createdByUserId: userId },
        { tenantId, name: "Rahul Kumar", email: "rahul@example.com", createdByUserId: userId },
        { tenantId, name: "Asha Iyer", phone: "+91 99999 88888", createdByUserId: userId },
      ],
    });
    const res = await request(app)
      .get("/contacts?q=rahul")
      .set("Authorization", `Bearer ${token}`);
    expect(res.status).toBe(200);
    expect(res.body.data).toHaveLength(1);
    expect(res.body.data[0].name).toBe("Rahul Kumar");
    expect(res.body.meta).toMatchObject({ page: 1, limit: 20, total: 1 });
  });
});

describe("PATCH /contacts/:id", () => {
  it("updates fields and bumps updated_at past created_at", async () => {
    const { token } = await seedAuthed("OWNER");
    const cre = await request(app)
      .post("/contacts")
      .set("Authorization", `Bearer ${token}`)
      .send({ name: "Old Name" });
    const created = cre.body.data;
    expect(created.createdAt).toBe(created.updatedAt);

    // Wait a tick so the timestamp delta is measurable.
    await new Promise((r) => setTimeout(r, 25));

    const upd = await request(app)
      .patch(`/contacts/${created.id}`)
      .set("Authorization", `Bearer ${token}`)
      .send({ name: "New Name", company: "Acme Pvt Ltd" });
    expect(upd.status).toBe(200);
    expect(upd.body.data.name).toBe("New Name");
    expect(upd.body.data.company).toBe("Acme Pvt Ltd");
    expect(new Date(upd.body.data.updatedAt).getTime()).toBeGreaterThan(
      new Date(created.createdAt).getTime(),
    );
  });
});

describe("DELETE /contacts/:id", () => {
  it("ADMIN can delete; MEMBER in same tenant gets 403", async () => {
    const { tenantId, token: ownerToken } = await seedAuthed("OWNER");
    const memberRow = await rawPrisma().user.create({
      data: {
        tenantId,
        email: "m@example.com",
        passwordHash: "x",
        role: "MEMBER",
        isVerified: true,
      },
    });
    const memberToken = signAccess({
      sub: memberRow.id,
      tenantId,
      role: "MEMBER",
    });

    const cre = await request(app)
      .post("/contacts")
      .set("Authorization", `Bearer ${ownerToken}`)
      .send({ name: "Doomed" });

    const reject = await request(app)
      .delete(`/contacts/${cre.body.data.id}`)
      .set("Authorization", `Bearer ${memberToken}`);
    expect(reject.status).toBe(403);

    const accept = await request(app)
      .delete(`/contacts/${cre.body.data.id}`)
      .set("Authorization", `Bearer ${ownerToken}`);
    expect(accept.status).toBe(204);
  });
});
