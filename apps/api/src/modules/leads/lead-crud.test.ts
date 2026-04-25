import { describe, it, expect } from "vitest";
import request from "supertest";
import { createApp } from "../../app.js";
// rawPrisma — cross-tenant test fixtures + post-condition reads.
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

describe("POST /leads", () => {
  it("creates a lead tied to the caller's tenant (auto-injected)", async () => {
    const { tenantId, token } = await seedAuthed("OWNER");
    const res = await request(app)
      .post("/leads")
      .set("Authorization", `Bearer ${token}`)
      .send({
        name: "Rahul Kumar",
        email: "rahul@example.com",
        phone: "+91 90000 11111",
        company: "Init Co",
        source: "Website",
      });
    expect(res.status).toBe(201);
    expect(res.body.data).toMatchObject({
      tenantId,
      name: "Rahul Kumar",
      email: "rahul@example.com",
      status: "NEW",
      assigneeId: null,
    });
    const row = await rawPrisma().lead.findUnique({
      where: { id: res.body.data.id },
    });
    expect(row?.tenantId).toBe(tenantId);
  });

  it("400 VALIDATION_ERROR when name missing", async () => {
    const { token } = await seedAuthed("OWNER");
    const res = await request(app)
      .post("/leads")
      .set("Authorization", `Bearer ${token}`)
      .send({ email: "noname@example.com" });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("VALIDATION_ERROR");
  });

  it("401 without bearer", async () => {
    const res = await request(app).post("/leads").send({ name: "x" });
    expect(res.status).toBe(401);
  });
});

describe("GET /leads", () => {
  it("paginates: page=2&limit=20 of 100 rows returns 20 with meta.total=100", async () => {
    const { tenantId, userId, token } = await seedAuthed("OWNER");
    await rawPrisma().lead.createMany({
      data: Array.from({ length: 100 }, (_, i) => ({
        tenantId,
        name: `Lead ${String(i + 1).padStart(3, "0")}`,
        createdByUserId: userId,
      })),
    });
    const res = await request(app)
      .get("/leads?page=2&limit=20&sort=name&order=asc")
      .set("Authorization", `Bearer ${token}`);
    expect(res.status).toBe(200);
    expect(res.body.data).toHaveLength(20);
    expect(res.body.meta).toEqual({ page: 2, limit: 20, total: 100 });
    expect(res.body.data[0].name).toBe("Lead 021");
  });

  it("400 VALIDATION_ERROR on bad query params", async () => {
    const { token } = await seedAuthed("OWNER");
    const res = await request(app)
      .get("/leads?limit=999")
      .set("Authorization", `Bearer ${token}`);
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("VALIDATION_ERROR");
  });
});

describe("GET /leads/:id, PATCH, DELETE", () => {
  it("get + update flow works", async () => {
    const { token } = await seedAuthed("OWNER");
    const cre = await request(app)
      .post("/leads")
      .set("Authorization", `Bearer ${token}`)
      .send({ name: "First" });
    const id = cre.body.data.id;

    const fetched = await request(app)
      .get(`/leads/${id}`)
      .set("Authorization", `Bearer ${token}`);
    expect(fetched.status).toBe(200);
    expect(fetched.body.data.name).toBe("First");

    const upd = await request(app)
      .patch(`/leads/${id}`)
      .set("Authorization", `Bearer ${token}`)
      .send({ status: "QUALIFIED", notes: "Hot lead" });
    expect(upd.status).toBe(200);
    expect(upd.body.data.status).toBe("QUALIFIED");
    expect(upd.body.data.notes).toBe("Hot lead");
  });

  it("PATCH with invalid status → 400 VALIDATION_ERROR", async () => {
    const { token } = await seedAuthed("OWNER");
    const cre = await request(app)
      .post("/leads")
      .set("Authorization", `Bearer ${token}`)
      .send({ name: "Bad" });
    const res = await request(app)
      .patch(`/leads/${cre.body.data.id}`)
      .set("Authorization", `Bearer ${token}`)
      .send({ status: "BOGUS" });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("VALIDATION_ERROR");
  });

  it("ADMIN can DELETE → 204; row is soft-deleted (Story 10.2)", async () => {
    const { token } = await seedAuthed("ADMIN");
    const cre = await request(app)
      .post("/leads")
      .set("Authorization", `Bearer ${token}`)
      .send({ name: "Doomed" });
    const res = await request(app)
      .delete(`/leads/${cre.body.data.id}`)
      .set("Authorization", `Bearer ${token}`);
    expect(res.status).toBe(204);
    // Story 10.2 — DELETE is now soft-delete: the row stays in the DB with
    // `deletedAt` set; default-scoped queries hide it. Read via rawPrisma to
    // bypass the extension auto-filter and confirm the soft-delete columns.
    const row = await rawPrisma().lead.findUnique({
      where: { id: cre.body.data.id },
    });
    expect(row).not.toBeNull();
    expect(row!.deletedAt).not.toBeNull();
    expect(row!.deletedByUserId).not.toBeNull();
  });

  it("MEMBER in same tenant cannot DELETE — 403", async () => {
    const { tenantId, token: ownerToken } = await seedAuthed("OWNER");
    // Attach a MEMBER to the same tenant
    const memberRow = await rawPrisma().user.create({
      data: {
        tenantId,
        email: "member@example.com",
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
      .post("/leads")
      .set("Authorization", `Bearer ${ownerToken}`)
      .send({ name: "Doomed" });
    const res = await request(app)
      .delete(`/leads/${cre.body.data.id}`)
      .set("Authorization", `Bearer ${memberToken}`);
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe("FORBIDDEN");
  });
});
