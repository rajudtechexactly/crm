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
  await rawPrisma().tenant.update({
    where: { id: t.tenantId },
    data: { gstin: "27ABCDE1234F1Z5" },
  });
  return {
    tenantId: t.tenantId,
    userId: t.userId,
    token: signAccess({ sub: t.userId, tenantId: t.tenantId, role: "OWNER" }),
  };
}

const minimalBody = {
  customerSnapshot: { name: "Acme Customer", email: "billing@acme.test" },
  issueDate: "2026-04-22",
  currency: "INR",
  lines: [
    { description: "Annual plan", quantity: "1", unitPriceCents: 100_000, taxRatePercent: 18 },
  ],
};

async function createSentInvoice(token: string): Promise<{ id: string; totalCents: bigint }> {
  const res = await request(app)
    .post("/invoices")
    .set("Authorization", `Bearer ${token}`)
    .send(minimalBody);
  if (res.status !== 201) throw new Error(`createInvoice failed: ${res.status}`);
  const id = res.body.data.id as string;
  await rawPrisma().invoice.update({ where: { id }, data: { status: "SENT" } });
  const inv = await rawPrisma().invoice.findUnique({
    where: { id },
    select: { totalCents: true },
  });
  return { id, totalCents: inv!.totalCents };
}

function pay(token: string, invoiceId: string, body: Record<string, unknown>) {
  return request(app)
    .post(`/invoices/${invoiceId}/payments`)
    .set("Authorization", `Bearer ${token}`)
    .send(body);
}

describe("POST /invoices/:id/payments — manual", () => {
  it("AC1: full payment flips invoice to PAID with paidCents == totalCents", async () => {
    const { token } = await seedAuthed();
    const { id, totalCents } = await createSentInvoice(token);

    const res = await pay(token, id, {
      amountCents: Number(totalCents),
      method: "UPI",
      paidAt: "2026-04-23T10:00:00.000Z",
      reference: "UPI-REF-001",
    });
    expect(res.status).toBe(201);
    expect(res.body.data.invoiceStatus).toBe("PAID");
    expect(res.body.data.payment.amountCents).toBe(totalCents.toString());

    const invoice = await rawPrisma().invoice.findUnique({ where: { id } });
    expect(invoice!.status).toBe("PAID");
    expect(invoice!.paidCents).toBe(totalCents);
  });

  it("AC2: two partial payments — status stays SENT after first, flips to PAID after second", async () => {
    const { token } = await seedAuthed();
    const { id, totalCents } = await createSentInvoice(token);
    const half = Number(totalCents / 2n);

    const r1 = await pay(token, id, {
      amountCents: half,
      method: "BANK_TRANSFER",
      paidAt: "2026-04-23T10:00:00.000Z",
    });
    expect(r1.status).toBe(201);
    expect(r1.body.data.invoiceStatus).toBe("SENT");

    let invoice = await rawPrisma().invoice.findUnique({ where: { id } });
    expect(invoice!.status).toBe("SENT");
    expect(invoice!.paidCents).toBe(BigInt(half));
    expect(invoice!.totalCents - invoice!.paidCents).toBeGreaterThan(0n);

    const r2 = await pay(token, id, {
      amountCents: Number(totalCents) - half,
      method: "BANK_TRANSFER",
      paidAt: "2026-04-23T11:00:00.000Z",
    });
    expect(r2.body.data.invoiceStatus).toBe("PAID");

    invoice = await rawPrisma().invoice.findUnique({ where: { id } });
    expect(invoice!.status).toBe("PAID");
    expect(invoice!.paidCents).toBe(totalCents);
  });

  it("zero amount → 400 VALIDATION_ERROR", async () => {
    const { token } = await seedAuthed();
    const { id } = await createSentInvoice(token);
    const res = await pay(token, id, {
      amountCents: 0,
      method: "CASH",
      paidAt: "2026-04-23T10:00:00.000Z",
    });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("VALIDATION_ERROR");
  });

  it("STRIPE method via manual endpoint → 400 (must use webhook)", async () => {
    const { token } = await seedAuthed();
    const { id } = await createSentInvoice(token);
    const res = await pay(token, id, {
      amountCents: 1000,
      method: "STRIPE",
      paidAt: "2026-04-23T10:00:00.000Z",
    });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("VALIDATION_ERROR");
  });

  it("DRAFT invoice → 409 INVOICE_NOT_PAYABLE", async () => {
    const { token } = await seedAuthed();
    const draftRes = await request(app)
      .post("/invoices")
      .set("Authorization", `Bearer ${token}`)
      .send(minimalBody);
    const id = draftRes.body.data.id;

    const res = await pay(token, id, {
      amountCents: 1000,
      method: "CASH",
      paidAt: "2026-04-23T10:00:00.000Z",
    });
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe("INVOICE_NOT_PAYABLE");
  });

  it("CANCELLED invoice → 409 INVOICE_NOT_PAYABLE", async () => {
    const { token } = await seedAuthed();
    const { id } = await createSentInvoice(token);
    await rawPrisma().invoice.update({ where: { id }, data: { status: "CANCELLED" } });

    const res = await pay(token, id, {
      amountCents: 1000,
      method: "CASH",
      paidAt: "2026-04-23T10:00:00.000Z",
    });
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe("INVOICE_NOT_PAYABLE");
  });

  it("cross-tenant invoice → 404", async () => {
    const a = await seedAuthed("Alpha");
    const b = await seedAuthed("Bravo");
    const { id } = await createSentInvoice(b.token);

    const res = await pay(a.token, id, {
      amountCents: 1000,
      method: "CASH",
      paidAt: "2026-04-23T10:00:00.000Z",
    });
    expect(res.status).toBe(404);
  });
});
