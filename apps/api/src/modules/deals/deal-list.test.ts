import { describe, it, expect } from "vitest";
import request from "supertest";
import { createApp } from "../../app.js";
import { rawPrisma } from "../../shared/db-escape.js";
import { signAccess } from "../../shared/jwt.js";
import { createWithOwner } from "../tenants/repo.js";

const app = createApp();

async function seedAuthed(orgName = "Acme") {
  const t = await rawPrisma().$transaction((tx) =>
    createWithOwner(tx, {
      orgName,
      email: `${orgName.toLowerCase()}@example.com`,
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

async function seedContact(tenantId: string, userId: string, name = "Acme Inc") {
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

async function getStage(tenantId: string, name: string) {
  const s = await rawPrisma().dealStage.findFirst({ where: { tenantId, name } });
  return s!.id;
}

async function createDeal(token: string, body: Record<string, unknown>) {
  const res = await request(app)
    .post("/deals")
    .set("Authorization", `Bearer ${token}`)
    .send(body);
  if (res.status !== 201) throw new Error(`createDeal failed: ${res.status} ${JSON.stringify(res.body)}`);
  return res.body.data;
}

describe("GET /deals — listing & forecast math", () => {
  it("list returns stage, value, owner, contact name on every row", async () => {
    const { tenantId, userId, token } = await seedAuthed();
    const contactId = await seedContact(tenantId, userId, "First Contact");
    const stageId = await getStage(tenantId, "Proposal");
    await createDeal(token, { title: "Deal A", valueCents: 100, stageId, contactId });

    const res = await request(app).get("/deals").set("Authorization", `Bearer ${token}`);
    expect(res.status).toBe(200);
    expect(res.body.data).toHaveLength(1);
    expect(res.body.data[0]).toMatchObject({
      title: "Deal A",
      stageId,
      stageName: "Proposal",
      valueCents: "100",
      ownerUserId: userId,
      contactId,
      contactName: "First Contact",
    });
    // Each row carries owner email + name (nullable) for the FE chip.
    expect(res.body.data[0]).toHaveProperty("ownerEmail");
    expect(res.body.data[0]).toHaveProperty("ownerName");
  });

  it("AC: stage probability=70 → weightedValueCents = value × 0.7", async () => {
    const { tenantId, userId, token } = await seedAuthed();
    const contactId = await seedContact(tenantId, userId);
    const negotiationStageId = await getStage(tenantId, "Negotiation"); // probability 70

    await createDeal(token, {
      title: "Big one",
      valueCents: 1_000_000,
      stageId: negotiationStageId,
      contactId,
    });

    const res = await request(app).get("/deals").set("Authorization", `Bearer ${token}`);
    expect(res.status).toBe(200);
    expect(res.body.data[0].stageProbability).toBe(70);
    // 1,000,000 × 70 / 100 = 700,000
    expect(res.body.data[0].weightedValueCents).toBe("700000");
  });

  it("filters by stageId", async () => {
    const { tenantId, userId, token } = await seedAuthed();
    const contactId = await seedContact(tenantId, userId);
    const proposalId = await getStage(tenantId, "Proposal");
    const qualifiedId = await getStage(tenantId, "Qualified");

    await createDeal(token, { title: "Proposal A", valueCents: 100, stageId: proposalId, contactId });
    await createDeal(token, { title: "Proposal B", valueCents: 200, stageId: proposalId, contactId });
    await createDeal(token, { title: "Qualified C", valueCents: 300, stageId: qualifiedId, contactId });

    const res = await request(app)
      .get(`/deals?stageId=${proposalId}`)
      .set("Authorization", `Bearer ${token}`);
    expect(res.status).toBe(200);
    expect(res.body.data).toHaveLength(2);
    expect(res.body.meta.total).toBe(2);
    for (const d of res.body.data as Array<{ stageId: string }>) {
      expect(d.stageId).toBe(proposalId);
    }
  });

  it("paginates: limit=2 with 3 deals → 2 rows on page 1, total 3", async () => {
    const { tenantId, userId, token } = await seedAuthed();
    const contactId = await seedContact(tenantId, userId);
    const stageId = await getStage(tenantId, "Qualified");
    for (const t of ["Deal Alpha", "Deal Bravo", "Deal Charlie"]) {
      await createDeal(token, { title: t, valueCents: 100, stageId, contactId });
    }
    const res = await request(app).get("/deals?limit=2&page=1").set("Authorization", `Bearer ${token}`);
    expect(res.body.data).toHaveLength(2);
    expect(res.body.meta).toMatchObject({ page: 1, limit: 2, total: 3 });
  });
});
