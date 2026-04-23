import { describe, it, expect } from "vitest";
import request from "supertest";
import { createApp } from "../../app.js";
import { rawPrisma } from "../../shared/db-escape.js";
import { signAccess } from "../../shared/jwt.js";
import { createWithOwner } from "../tenants/repo.js";

const app = createApp();

async function seedAuthed() {
  const t = await rawPrisma().$transaction((tx) =>
    createWithOwner(tx, {
      orgName: "Acme",
      email: "owner@acme.test",
      password: "Aa1bcdefghij",
    }),
  );
  await rawPrisma().user.update({
    where: { id: t.userId },
    data: { isVerified: true },
  });
  return {
    tenantId: t.tenantId,
    userId: t.userId,
    token: signAccess({ sub: t.userId, tenantId: t.tenantId, role: "OWNER" }),
  };
}

async function seedContact(tenantId: string, userId: string) {
  const c = await rawPrisma().contact.create({
    data: {
      tenantId,
      name: "C",
      email: "c@example.com",
      createdByUserId: userId,
    },
  });
  return c.id;
}

async function getStage(tenantId: string, name: string) {
  const s = await rawPrisma().dealStage.findFirst({ where: { tenantId, name } });
  return s!.id;
}

async function createDeal(token: string, body: Record<string, unknown>) {
  const res = await request(app)
    .post("/deals")
    .set("Authorization", `Bearer ${token}`)
    .send(body);
  return res.body.data;
}

describe("PATCH /deals/:id — stage transitions", () => {
  it("changing stageId inserts a history row with correct from/to/movedBy", async () => {
    const { tenantId, userId, token } = await seedAuthed();
    const contactId = await seedContact(tenantId, userId);
    const startId = await getStage(tenantId, "Lead In");
    const targetId = await getStage(tenantId, "Negotiation");

    const deal = await createDeal(token, {
      title: "Move me",
      valueCents: 100_000,
      stageId: startId,
      contactId,
    });

    // After create there is exactly ONE history row (initial).
    let history = await rawPrisma().dealStageHistory.findMany({ where: { dealId: deal.id } });
    expect(history).toHaveLength(1);
    expect(history[0]!.fromStageId).toBeNull();
    expect(history[0]!.toStageId).toBe(startId);

    // Move to Negotiation (probability 70).
    const res = await request(app)
      .patch(`/deals/${deal.id}`)
      .set("Authorization", `Bearer ${token}`)
      .send({ stageId: targetId, note: "Customer asked for terms" });
    expect(res.status).toBe(200);
    expect(res.body.data.stageId).toBe(targetId);
    expect(res.body.data.stageName).toBe("Negotiation");
    // weighted = 100_000 * 70 / 100 = 70_000
    expect(res.body.data.weightedValueCents).toBe("70000");

    history = await rawPrisma().dealStageHistory.findMany({
      where: { dealId: deal.id },
      orderBy: { createdAt: "asc" },
    });
    expect(history).toHaveLength(2);
    expect(history[1]).toMatchObject({
      fromStageId: startId,
      toStageId: targetId,
      movedByUserId: userId,
      note: "Customer asked for terms",
    });

    // Detail endpoint surfaces history (newest-first).
    const detail = await request(app)
      .get(`/deals/${deal.id}`)
      .set("Authorization", `Bearer ${token}`);
    expect(detail.body.data.history).toHaveLength(2);
    expect(detail.body.data.history[0].toStageId).toBe(targetId);
  });

  it("title-only PATCH does NOT insert a history row", async () => {
    const { tenantId, userId, token } = await seedAuthed();
    const contactId = await seedContact(tenantId, userId);
    const stageId = await getStage(tenantId, "Qualified");

    const deal = await createDeal(token, {
      title: "Original",
      valueCents: 100,
      stageId,
      contactId,
    });
    const before = await rawPrisma().dealStageHistory.count({ where: { dealId: deal.id } });

    const res = await request(app)
      .patch(`/deals/${deal.id}`)
      .set("Authorization", `Bearer ${token}`)
      .send({ title: "Renamed" });
    expect(res.status).toBe(200);
    expect(res.body.data.title).toBe("Renamed");

    const after = await rawPrisma().dealStageHistory.count({ where: { dealId: deal.id } });
    expect(after).toBe(before);
  });

  it("transition to Won stage flips status=WON and sets actualCloseDate", async () => {
    const { tenantId, userId, token } = await seedAuthed();
    const contactId = await seedContact(tenantId, userId);
    const startId = await getStage(tenantId, "Negotiation");
    const wonId = await getStage(tenantId, "Won");

    const deal = await createDeal(token, {
      title: "Almost won",
      valueCents: 50_000,
      stageId: startId,
      contactId,
    });
    expect(deal.status).toBe("OPEN");
    expect(deal.actualCloseDate).toBeNull();

    const res = await request(app)
      .patch(`/deals/${deal.id}`)
      .set("Authorization", `Bearer ${token}`)
      .send({ stageId: wonId });
    expect(res.status).toBe(200);
    expect(res.body.data.status).toBe("WON");
    expect(res.body.data.actualCloseDate).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it("setting stageId to the SAME stage does not insert a duplicate row", async () => {
    const { tenantId, userId, token } = await seedAuthed();
    const contactId = await seedContact(tenantId, userId);
    const stageId = await getStage(tenantId, "Qualified");

    const deal = await createDeal(token, {
      title: "Static",
      valueCents: 100,
      stageId,
      contactId,
    });
    const before = await rawPrisma().dealStageHistory.count({ where: { dealId: deal.id } });

    const res = await request(app)
      .patch(`/deals/${deal.id}`)
      .set("Authorization", `Bearer ${token}`)
      .send({ stageId });
    expect(res.status).toBe(200);

    const after = await rawPrisma().dealStageHistory.count({ where: { dealId: deal.id } });
    expect(after).toBe(before);
  });
});
