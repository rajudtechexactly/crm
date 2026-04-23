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

const STATUSES = ["NEW", "CONTACTED", "QUALIFIED", "LOST"] as const;

describe("GET /leads search + filters", () => {
  it("?q=Rahul over 1000 leads returns matches in <500ms", async () => {
    const { tenantId, userId, token } = await seedAuthed("OWNER");
    const rows = Array.from({ length: 1000 }, (_, i) => ({
      tenantId,
      name: i % 50 === 0 ? `Rahul Kumar ${i}` : `Lead ${i}`,
      email: i % 75 === 0 ? `rahul${i}@example.com` : `lead${i}@example.com`,
      createdByUserId: userId,
      status: STATUSES[i % 4]!,
    }));
    await rawPrisma().lead.createMany({ data: rows });

    const start = Date.now();
    const res = await request(app)
      .get("/leads?q=Rahul&limit=100")
      .set("Authorization", `Bearer ${token}`);
    const elapsed = Date.now() - start;

    expect(res.status).toBe(200);
    expect(elapsed).toBeLessThan(500);
    expect(res.body.meta.total).toBeGreaterThan(0);
    for (const row of res.body.data) {
      const inName = (row.name as string).toLowerCase().includes("rahul");
      const inEmail = (row.email as string | null)?.toLowerCase().includes("rahul");
      expect(inName || inEmail).toBe(true);
    }
  });

  it("?status=QUALIFIED&assigneeId=X returns only matches", async () => {
    const { tenantId, userId, token } = await seedAuthed("OWNER");
    const member = await rawPrisma().user.create({
      data: {
        tenantId,
        email: "m@example.com",
        passwordHash: "x",
        role: "MEMBER",
        isVerified: true,
      },
    });
    await rawPrisma().lead.createMany({
      data: [
        { tenantId, name: "A", status: "QUALIFIED", assigneeId: member.id, createdByUserId: userId },
        { tenantId, name: "B", status: "QUALIFIED", assigneeId: userId, createdByUserId: userId },
        { tenantId, name: "C", status: "NEW", assigneeId: member.id, createdByUserId: userId },
        { tenantId, name: "D", status: "LOST", assigneeId: null, createdByUserId: userId },
      ],
    });

    const res = await request(app)
      .get(`/leads?status=QUALIFIED&assigneeId=${member.id}`)
      .set("Authorization", `Bearer ${token}`);
    expect(res.status).toBe(200);
    expect(res.body.data).toHaveLength(1);
    expect(res.body.data[0].name).toBe("A");
  });

  it("?assigneeId=unassigned returns rows with null assignee", async () => {
    const { tenantId, userId, token } = await seedAuthed("OWNER");
    await rawPrisma().lead.createMany({
      data: [
        { tenantId, name: "Has", assigneeId: userId, createdByUserId: userId },
        { tenantId, name: "Empty", assigneeId: null, createdByUserId: userId },
      ],
    });
    const res = await request(app)
      .get("/leads?assigneeId=unassigned")
      .set("Authorization", `Bearer ${token}`);
    expect(res.status).toBe(200);
    expect(res.body.data).toHaveLength(1);
    expect(res.body.data[0].name).toBe("Empty");
  });
});
