import { describe, it, expect } from "vitest";
import request from "supertest";
import { createApp } from "../../app.js";
import { rawPrisma } from "../../shared/db-escape.js";
import { signAccess } from "../../shared/jwt.js";
import { createWithOwner } from "../tenants/repo.js";
import type { Role } from "@crm/shared-types";

const app = createApp();

type SeedResult = {
  tenantId: string;
  userId: string;
  token: string;
};

async function seedAuthed(role: Role = "OWNER", orgName = "Acme"): Promise<SeedResult> {
  const t = await rawPrisma().$transaction((tx) =>
    createWithOwner(tx, {
      orgName,
      email: `${orgName.toLowerCase()}@example.com`,
      password: "Aa1bcdefghij",
    }),
  );
  await rawPrisma().user.update({
    where: { id: t.userId },
    data: { isVerified: true, role },
  });
  return {
    tenantId: t.tenantId,
    userId: t.userId,
    token: signAccess({ sub: t.userId, tenantId: t.tenantId, role }),
  };
}

async function seedContact(tenantId: string, userId: string, name = "Wile E. Coyote"): Promise<string> {
  const c = await rawPrisma().contact.create({
    data: {
      tenantId,
      name,
      email: `${name.toLowerCase().replace(/\W+/g, ".")}@example.com`,
      createdByUserId: userId,
    },
  });
  return c.id;
}

async function getStage(tenantId: string, name: string): Promise<string> {
  const s = await rawPrisma().dealStage.findFirst({
    where: { tenantId, name },
  });
  if (!s) throw new Error(`stage ${name} not found for tenant`);
  return s.id;
}

describe("POST /deals", () => {
  it("creates a deal linked to the contact + writes initial history row", async () => {
    const { tenantId, userId, token } = await seedAuthed();
    const contactId = await seedContact(tenantId, userId);
    const stageId = await getStage(tenantId, "Qualified");

    const res = await request(app)
      .post("/deals")
      .set("Authorization", `Bearer ${token}`)
      .send({
        title: "Annual contract",
        valueCents: 1_000_000,
        stageId,
        contactId,
        expectedCloseDate: "2026-06-30",
      });

    expect(res.status).toBe(201);
    expect(res.body.success).toBe(true);
    expect(res.body.data).toMatchObject({
      title: "Annual contract",
      valueCents: "1000000",
      stageId,
      stageName: "Qualified",
      stageProbability: 25,
      contactId,
      ownerUserId: userId,
      status: "OPEN",
      // 1,000,000 * 25 / 100 = 250,000
      weightedValueCents: "250000",
    });

    const history = await rawPrisma().dealStageHistory.findMany({
      where: { dealId: res.body.data.id },
    });
    expect(history).toHaveLength(1);
    expect(history[0]).toMatchObject({
      fromStageId: null,
      toStageId: stageId,
      movedByUserId: userId,
    });
  });

  it("create with a Won stage flips status=WON and sets actualCloseDate", async () => {
    const { tenantId, userId, token } = await seedAuthed();
    const contactId = await seedContact(tenantId, userId);
    const wonStageId = await getStage(tenantId, "Won");

    const res = await request(app)
      .post("/deals")
      .set("Authorization", `Bearer ${token}`)
      .send({
        title: "Easy win",
        valueCents: 50_000,
        stageId: wonStageId,
        contactId,
      });
    expect(res.status).toBe(201);
    expect(res.body.data.status).toBe("WON");
    expect(res.body.data.actualCloseDate).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    // weighted = 50_000 * 100 / 100 = 50_000
    expect(res.body.data.weightedValueCents).toBe("50000");
  });

  it("contact from another tenant → 404 CONTACT_NOT_FOUND", async () => {
    const a = await seedAuthed("OWNER", "Alpha");
    const b = await seedAuthed("OWNER", "Bravo");
    const bContactId = await seedContact(b.tenantId, b.userId, "B Contact");
    const aStageId = await getStage(a.tenantId, "Qualified");

    const res = await request(app)
      .post("/deals")
      .set("Authorization", `Bearer ${a.token}`)
      .send({
        title: "Sneaky",
        valueCents: 1000,
        stageId: aStageId,
        contactId: bContactId,
      });
    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe("CONTACT_NOT_FOUND");
  });

  it("stage from another tenant → 404 STAGE_NOT_FOUND", async () => {
    const a = await seedAuthed("OWNER", "Alpha");
    const b = await seedAuthed("OWNER", "Bravo");
    const aContactId = await seedContact(a.tenantId, a.userId);
    const bStageId = await getStage(b.tenantId, "Qualified");

    const res = await request(app)
      .post("/deals")
      .set("Authorization", `Bearer ${a.token}`)
      .send({
        title: "Sneaky",
        valueCents: 1000,
        stageId: bStageId,
        contactId: aContactId,
      });
    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe("STAGE_NOT_FOUND");
  });

  it("400 VALIDATION_ERROR when required fields missing", async () => {
    const { token } = await seedAuthed();
    const res = await request(app)
      .post("/deals")
      .set("Authorization", `Bearer ${token}`)
      .send({});
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("VALIDATION_ERROR");
    const fields = (res.body.error.details as Array<{ field: string }>).map((d) => d.field);
    for (const f of ["title", "valueCents", "stageId", "contactId"]) {
      expect(fields).toContain(f);
    }
  });
});
