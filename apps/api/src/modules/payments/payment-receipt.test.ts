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

async function createSentInvoice(token: string): Promise<string> {
  const res = await request(app)
    .post("/invoices")
    .set("Authorization", `Bearer ${token}`)
    .send(minimalBody);
  const id = res.body.data.id;
  await rawPrisma().invoice.update({ where: { id }, data: { status: "SENT" } });
  return id;
}

async function recordPayment(
  token: string,
  invoiceId: string,
  amountCents: number,
  paidAt: string,
): Promise<string> {
  const res = await request(app)
    .post(`/invoices/${invoiceId}/payments`)
    .set("Authorization", `Bearer ${token}`)
    .send({ amountCents, method: "UPI", paidAt, reference: `REF-${amountCents}` });
  if (res.status !== 201) {
    throw new Error(`recordPayment failed: ${res.status} ${JSON.stringify(res.body)}`);
  }
  return res.body.data.payment.id as string;
}

describe("AC1 — payment history (locks the contract)", () => {
  it("invoice with 2 payments → list returns both with date/amount/method", async () => {
    const { token } = await seedAuthed();
    const invoiceId = await createSentInvoice(token);
    await recordPayment(token, invoiceId, 30_000, "2026-04-22T10:00:00.000Z");
    await recordPayment(token, invoiceId, 88_000, "2026-04-23T10:00:00.000Z");

    const res = await request(app)
      .get(`/invoices/${invoiceId}/payments`)
      .set("Authorization", `Bearer ${token}`);
    expect(res.status).toBe(200);
    expect(res.body.data).toHaveLength(2);
    for (const row of res.body.data as Array<Record<string, unknown>>) {
      expect(row).toHaveProperty("paidAt");
      expect(row).toHaveProperty("amountCents");
      expect(row).toHaveProperty("method");
    }
  });
});

describe("AC2 — GET /payments/:id/receipt", () => {
  it("returns a real PDF (200, application/pdf, %PDF magic bytes, attachment disposition)", async () => {
    const { token } = await seedAuthed();
    const invoiceId = await createSentInvoice(token);
    const paymentId = await recordPayment(
      token,
      invoiceId,
      118_000,
      "2026-04-23T10:00:00.000Z",
    );

    const res = await request(app)
      .get(`/payments/${paymentId}/receipt`)
      .set("Authorization", `Bearer ${token}`)
      .responseType("blob");

    expect(res.status).toBe(200);
    expect(res.headers["content-type"]).toMatch(/^application\/pdf/);
    expect(res.headers["content-disposition"]).toMatch(
      /^attachment; filename="RCPT-[0-9A-F]{8}\.pdf"$/,
    );
    // PDF magic bytes — first 4 bytes are %PDF.
    const body = res.body as Buffer;
    expect(body.length).toBeGreaterThan(1000);
    expect(body.slice(0, 4).toString()).toBe("%PDF");
  });

  it("cross-tenant payment id → 404", async () => {
    const a = await seedAuthed("Alpha");
    const b = await seedAuthed("Bravo");
    const bInvoice = await createSentInvoice(b.token);
    const bPaymentId = await recordPayment(
      b.token,
      bInvoice,
      1000,
      "2026-04-23T10:00:00.000Z",
    );

    const res = await request(app)
      .get(`/payments/${bPaymentId}/receipt`)
      .set("Authorization", `Bearer ${a.token}`);
    expect(res.status).toBe(404);
  });

  it("unknown payment id → 404", async () => {
    const { token } = await seedAuthed();
    const res = await request(app)
      .get("/payments/00000000-0000-0000-0000-000000000000/receipt")
      .set("Authorization", `Bearer ${token}`);
    expect(res.status).toBe(404);
  });

  it("non-UUID id → 400 VALIDATION_ERROR (uuidIdParamSchema)", async () => {
    const { token } = await seedAuthed();
    const res = await request(app)
      .get("/payments/not-a-uuid/receipt")
      .set("Authorization", `Bearer ${token}`);
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("VALIDATION_ERROR");
  });
});
