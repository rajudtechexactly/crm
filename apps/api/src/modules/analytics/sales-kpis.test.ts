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
      email: `${orgName.toLowerCase()}-${Date.now()}-${Math.random()}@example.com`,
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
      name: `Customer-${Math.random()}`,
      email: `c-${Math.random()}@x.test`,
      createdByUserId: userId,
    },
  });
  return c.id;
}

async function getStage(tenantId: string, name: string) {
  const s = await rawPrisma().dealStage.findFirst({
    where: { tenantId, name },
  });
  return s!.id;
}

async function seedDeal(opts: {
  tenantId: string;
  userId: string;
  contactId: string;
  stageId: string;
  status: "OPEN" | "WON" | "LOST";
  valueCents: number;
  currency?: string;
  actualCloseDate?: Date | null;
}) {
  return rawPrisma().deal.create({
    data: {
      tenantId: opts.tenantId,
      title: `Deal ${Math.random()}`,
      valueCents: BigInt(opts.valueCents),
      currency: opts.currency ?? "INR",
      stageId: opts.stageId,
      contactId: opts.contactId,
      ownerUserId: opts.userId,
      createdByUserId: opts.userId,
      status: opts.status,
      actualCloseDate: opts.actualCloseDate ?? null,
    },
  });
}

async function seedPaidInvoice(opts: {
  tenantId: string;
  userId: string;
  totalCents: number;
  issueDate: Date;
}) {
  // Sequence number — get max for the tenant or start at 1.
  const maxSeq = await rawPrisma().invoice.aggregate({
    where: { tenantId: opts.tenantId },
    _max: { numberSeq: true },
  });
  const numberSeq = (maxSeq._max.numberSeq ?? 0) + 1;
  return rawPrisma().invoice.create({
    data: {
      tenantId: opts.tenantId,
      number: `INV-2026-${String(numberSeq).padStart(4, "0")}`,
      numberSeq,
      year: 2026,
      status: "PAID",
      customerSnapshot: { name: "Cust" } as never,
      issueDate: opts.issueDate,
      currency: "INR",
      subtotalCents: BigInt(opts.totalCents),
      taxCents: 0n,
      totalCents: BigInt(opts.totalCents),
      paidCents: BigInt(opts.totalCents),
      tenantStateCode: "27",
      createdByUserId: opts.userId,
    },
  });
}

function todayString(): string {
  return new Date().toISOString().slice(0, 10);
}

function daysAgo(n: number): Date {
  return new Date(Date.now() - n * 24 * 3600_000);
}

describe("Story 14.1 — GET /analytics/sales-kpis", () => {
  it("empty tenant → all zeros + currency=INR + mixedCurrencies=false", async () => {
    const { token } = await seedAuthed("Empty");
    const res = await request(app)
      .get("/analytics/sales-kpis")
      .set("Authorization", `Bearer ${token}`);
    expect(res.status).toBe(200);
    const d = res.body.data;
    expect(d.currency).toBe("INR");
    expect(d.mixedCurrencies).toBe(false);
    expect(d.pipelineValue).toEqual({ openDealCount: 0, valueCents: "0" });
    expect(d.won).toEqual({ dealCount: 0, valueCents: "0" });
    expect(d.lost).toEqual({ dealCount: 0, valueCents: "0" });
    expect(d.mrr.revenueCents).toBe("0");
    expect(d.mrr.paidInvoiceCount).toBe(0);
  });

  it("pipeline math: 3 OPEN deals (₹100 + ₹200 + ₹50) → openDealCount=3, valueCents=35000", async () => {
    const { tenantId, userId, token } = await seedAuthed("Pipe");
    const contactId = await seedContact(tenantId, userId);
    const newStageId = await getStage(tenantId, "Lead In");
    const wonStageId = await getStage(tenantId, "Won");
    const lostStageId = await getStage(tenantId, "Lost");
    await seedDeal({
      tenantId, userId, contactId, stageId: newStageId, status: "OPEN", valueCents: 10000,
    });
    await seedDeal({
      tenantId, userId, contactId, stageId: newStageId, status: "OPEN", valueCents: 20000,
    });
    await seedDeal({
      tenantId, userId, contactId, stageId: newStageId, status: "OPEN", valueCents: 5000,
    });
    // Closed deals — should NOT count toward pipeline.
    await seedDeal({
      tenantId, userId, contactId, stageId: wonStageId, status: "WON", valueCents: 99999,
      actualCloseDate: new Date(),
    });
    await seedDeal({
      tenantId, userId, contactId, stageId: lostStageId, status: "LOST", valueCents: 99999,
      actualCloseDate: new Date(),
    });

    const res = await request(app)
      .get("/analytics/sales-kpis")
      .set("Authorization", `Bearer ${token}`);
    expect(res.status).toBe(200);
    expect(res.body.data.pipelineValue).toEqual({
      openDealCount: 3,
      valueCents: "35000",
    });
  });

  it("won/lost windowed by actualCloseDate", async () => {
    const { tenantId, userId, token } = await seedAuthed("Win");
    const contactId = await seedContact(tenantId, userId);
    const wonStageId = await getStage(tenantId, "Won");
    // One inside the trailing 5 days, one 60 days ago.
    await seedDeal({
      tenantId, userId, contactId, stageId: wonStageId, status: "WON",
      valueCents: 10000, actualCloseDate: daysAgo(2),
    });
    await seedDeal({
      tenantId, userId, contactId, stageId: wonStageId, status: "WON",
      valueCents: 99999, actualCloseDate: daysAgo(60),
    });

    const from = daysAgo(7).toISOString().slice(0, 10);
    const to = todayString();
    const res = await request(app)
      .get(`/analytics/sales-kpis?from=${from}&to=${to}`)
      .set("Authorization", `Bearer ${token}`);
    expect(res.status).toBe(200);
    expect(res.body.data.won).toEqual({ dealCount: 1, valueCents: "10000" });
  });

  it("MRR ignores user filter — always trailing-30", async () => {
    const { tenantId, userId, token } = await seedAuthed("Mrr");
    // Paid invoice 25 days ago — should be inside trailing-30.
    await seedPaidInvoice({
      tenantId, userId, totalCents: 50000, issueDate: daysAgo(25),
    });
    // Paid invoice 60 days ago — should NOT be inside trailing-30.
    await seedPaidInvoice({
      tenantId, userId, totalCents: 99999, issueDate: daysAgo(60),
    });

    // User passes a single-day filter for today — irrelevant to MRR.
    const today = todayString();
    const res = await request(app)
      .get(`/analytics/sales-kpis?from=${today}&to=${today}`)
      .set("Authorization", `Bearer ${token}`);
    expect(res.status).toBe(200);
    expect(res.body.data.mrr.revenueCents).toBe("50000");
    expect(res.body.data.mrr.paidInvoiceCount).toBe(1);
  });

  it("cross-tenant isolation: tenant A's KPIs exclude tenant B's deals", async () => {
    const a = await seedAuthed("Alpha");
    const b = await seedAuthed("Bravo");
    const aContact = await seedContact(a.tenantId, a.userId);
    const bContact = await seedContact(b.tenantId, b.userId);
    const aWon = await getStage(a.tenantId, "Won");
    const bWon = await getStage(b.tenantId, "Won");
    await seedDeal({
      tenantId: a.tenantId, userId: a.userId, contactId: aContact,
      stageId: aWon, status: "WON", valueCents: 11111, actualCloseDate: daysAgo(3),
    });
    await seedDeal({
      tenantId: b.tenantId, userId: b.userId, contactId: bContact,
      stageId: bWon, status: "WON", valueCents: 99999, actualCloseDate: daysAgo(3),
    });

    const res = await request(app)
      .get("/analytics/sales-kpis")
      .set("Authorization", `Bearer ${a.token}`);
    expect(res.status).toBe(200);
    expect(res.body.data.won.dealCount).toBe(1);
    expect(res.body.data.won.valueCents).toBe("11111");
  });

  it("mixed-currency tenant → mixedCurrencies=true, currency=mode of OPEN deals", async () => {
    const { tenantId, userId, token } = await seedAuthed("Mix");
    const contactId = await seedContact(tenantId, userId);
    const newStageId = await getStage(tenantId, "Lead In");
    await seedDeal({
      tenantId, userId, contactId, stageId: newStageId,
      status: "OPEN", valueCents: 10000, currency: "INR",
    });
    await seedDeal({
      tenantId, userId, contactId, stageId: newStageId,
      status: "OPEN", valueCents: 50000, currency: "INR",
    });
    await seedDeal({
      tenantId, userId, contactId, stageId: newStageId,
      status: "OPEN", valueCents: 99999, currency: "USD",
    });
    const res = await request(app)
      .get("/analytics/sales-kpis")
      .set("Authorization", `Bearer ${token}`);
    expect(res.status).toBe(200);
    expect(res.body.data.mixedCurrencies).toBe(true);
    expect(res.body.data.currency).toBe("INR"); // mode = 2 INR > 1 USD
  });
});
