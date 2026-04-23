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

async function setTenantGstin(tenantId: string, gstin = "27ABCDE1234F1Z5") {
  await rawPrisma().tenant.update({ where: { id: tenantId }, data: { gstin } });
}

async function seedContact(tenantId: string, userId: string) {
  const c = await rawPrisma().contact.create({
    data: {
      tenantId,
      name: "Acme Customer",
      email: "billing@acme.test",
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
  if (res.status !== 201) {
    throw new Error(`createDeal failed: ${res.status} ${JSON.stringify(res.body)}`);
  }
  return res.body.data;
}

describe("POST /deals/:id/convert-to-invoice", () => {
  it("AC: WON deal → 201 + draft invoice prefilled (snapshot, line, dueDate=+30)", async () => {
    const { tenantId, userId, token } = await seedAuthed();
    await setTenantGstin(tenantId);
    const contactId = await seedContact(tenantId, userId);
    const wonStageId = await getStage(tenantId, "Won");
    const deal = await createDeal(token, {
      title: "Annual SaaS subscription",
      valueCents: 1_000_000,
      stageId: wonStageId,
      contactId,
    });
    expect(deal.status).toBe("WON");

    const res = await request(app)
      .post(`/deals/${deal.id}/convert-to-invoice`)
      .set("Authorization", `Bearer ${token}`);
    expect(res.status).toBe(201);
    expect(res.body.data.invoiceId).toEqual(expect.any(String));

    const invoice = await rawPrisma().invoice.findUnique({
      where: { id: res.body.data.invoiceId },
      include: { lines: true },
    });
    expect(invoice).not.toBeNull();
    expect(invoice!.status).toBe("DRAFT");
    expect(invoice!.currency).toBe("INR");
    expect(invoice!.notes).toBe("Created from deal: Annual SaaS subscription");

    const snapshot = invoice!.customerSnapshot as { name: string; email?: string };
    expect(snapshot.name).toBe("Acme Customer");
    expect(snapshot.email).toBe("billing@acme.test");

    expect(invoice!.lines).toHaveLength(1);
    expect(invoice!.lines[0]!.description).toBe("Annual SaaS subscription");
    expect(invoice!.lines[0]!.unitPriceCents).toBe(1_000_000n);
    expect(Number(invoice!.lines[0]!.taxRatePercent)).toBe(18);

    // dueDate = today + 30 days; allow ±1 day jitter for test crossing midnight.
    const due = new Date(invoice!.dueDate!).getTime();
    const issue = new Date(invoice!.issueDate).getTime();
    const days = Math.round((due - issue) / (24 * 60 * 60 * 1000));
    expect(days).toBe(30);
  });

  it("OPEN deal → 409 DEAL_NOT_WON", async () => {
    const { tenantId, userId, token } = await seedAuthed();
    await setTenantGstin(tenantId);
    const contactId = await seedContact(tenantId, userId);
    const stageId = await getStage(tenantId, "Qualified");
    const deal = await createDeal(token, {
      title: "In progress",
      valueCents: 100,
      stageId,
      contactId,
    });

    const res = await request(app)
      .post(`/deals/${deal.id}/convert-to-invoice`)
      .set("Authorization", `Bearer ${token}`);
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe("DEAL_NOT_WON");
  });

  it("LOST deal → 409 DEAL_NOT_WON", async () => {
    const { tenantId, userId, token } = await seedAuthed();
    await setTenantGstin(tenantId);
    const contactId = await seedContact(tenantId, userId);
    const lostStageId = await getStage(tenantId, "Lost");
    const deal = await createDeal(token, {
      title: "Lost deal",
      valueCents: 100,
      stageId: lostStageId,
      contactId,
    });
    expect(deal.status).toBe("LOST");

    const res = await request(app)
      .post(`/deals/${deal.id}/convert-to-invoice`)
      .set("Authorization", `Bearer ${token}`);
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe("DEAL_NOT_WON");
  });

  it("cross-tenant deal id → 404", async () => {
    const a = await seedAuthed("Alpha");
    const b = await seedAuthed("Bravo");
    await setTenantGstin(b.tenantId);
    const bContactId = await seedContact(b.tenantId, b.userId);
    const bWon = await getStage(b.tenantId, "Won");
    const bDeal = await createDeal(b.token, {
      title: "B's deal",
      valueCents: 100,
      stageId: bWon,
      contactId: bContactId,
    });

    const res = await request(app)
      .post(`/deals/${bDeal.id}/convert-to-invoice`)
      .set("Authorization", `Bearer ${a.token}`);
    expect(res.status).toBe(404);
  });

  it("tenant without GSTIN → 422 TENANT_STATE_REQUIRED (proves delegation to invoiceService)", async () => {
    const { tenantId, userId, token } = await seedAuthed();
    // Skip setTenantGstin — no GSTIN set.
    const contactId = await seedContact(tenantId, userId);

    // Without a GSTIN, we can't even create a WON deal because invoiceService.create
    // is the path we're testing. Seed the WON deal directly via rawPrisma to bypass.
    const wonStage = await rawPrisma().dealStage.findFirst({
      where: { tenantId, name: "Won" },
    });
    const deal = await rawPrisma().deal.create({
      data: {
        tenantId,
        title: "Won w/o GSTIN",
        valueCents: 100n,
        currency: "INR",
        stageId: wonStage!.id,
        contactId,
        ownerUserId: userId,
        createdByUserId: userId,
        status: "WON",
        actualCloseDate: new Date(),
      },
    });

    const res = await request(app)
      .post(`/deals/${deal.id}/convert-to-invoice`)
      .set("Authorization", `Bearer ${token}`);
    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe("TENANT_STATE_REQUIRED");
  });
});
