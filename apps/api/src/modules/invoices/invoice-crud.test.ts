import { describe, it, expect } from "vitest";
import request from "supertest";
import { createApp } from "../../app.js";
import { rawPrisma } from "../../shared/db-escape.js";
import { createWithOwner } from "../tenants/repo.js";
import { signAccess } from "../../shared/jwt.js";
import type { Role } from "@crm/shared-types";

const app = createApp();

async function seedAuthed(role: Role = "OWNER", orgName = "Acme"): Promise<{
  tenantId: string;
  userId: string;
  token: string;
}> {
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
  // Story 4.2 — invoices need a tenant GSTIN. `27...` = Maharashtra.
  await db.tenant.update({
    where: { id: created.tenantId },
    data: { gstin: "27ABCDE1234F1Z5" },
  });
  const token = signAccess({
    sub: created.userId,
    tenantId: created.tenantId,
    role,
  });
  return { tenantId: created.tenantId, userId: created.userId, token };
}

const minimalBody = {
  customerSnapshot: { name: "Acme Customer" },
  issueDate: "2026-04-22",
  currency: "INR",
  lines: [
    { description: "Annual plan", quantity: "1", unitPriceCents: 100_000_00, taxRatePercent: 18 },
  ],
};

describe("POST /invoices — totals + numbering", () => {
  it("computes subtotal/tax/total from lines and assigns INV-YYYY-NNNN", async () => {
    const { token } = await seedAuthed("OWNER");
    const res = await request(app)
      .post("/invoices")
      .set("Authorization", `Bearer ${token}`)
      .send({
        ...minimalBody,
        lines: [
          // Line 1: 2 × ₹500.00 = ₹1000 subtotal · 18% tax = ₹180 · total ₹1180
          { description: "Setup fee", quantity: "2", unitPriceCents: 50_000, taxRatePercent: 18 },
          // Line 2: 10 × ₹100.50 = ₹1005 subtotal · 5% tax = ₹50.25 (rounds to ₹50.25 = 5025 paise)
          { description: "Hours", quantity: "10", unitPriceCents: 10_050, taxRatePercent: 5 },
          // Line 3: 1 × ₹250 = ₹250 subtotal · 0% tax = ₹0
          { description: "Discount adjustment", quantity: "1", unitPriceCents: 25_000, taxRatePercent: 0 },
        ],
      });
    expect(res.status).toBe(201);
    expect(res.body.data.number).toMatch(/^INV-\d{4}-\d{4}$/);
    // 100000 + 100500 + 25000 = 225500 cents subtotal
    expect(res.body.data.subtotalCents).toBe(225500);
    // 18% of 100000 = 18000; 5% of 100500 = 5025; 0% of 25000 = 0 → 23025 cents
    expect(res.body.data.taxCents).toBe(23025);
    expect(res.body.data.totalCents).toBe(248525);
    expect(res.body.data.lines).toHaveLength(3);
    expect(res.body.data.lines[0].lineSubtotalCents).toBe(100000);
    expect(res.body.data.lines[0].lineTaxCents).toBe(18000);
  });

  it("400 VALIDATION_ERROR on empty lines[]", async () => {
    const { token } = await seedAuthed("OWNER");
    const res = await request(app)
      .post("/invoices")
      .set("Authorization", `Bearer ${token}`)
      .send({ ...minimalBody, lines: [] });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("VALIDATION_ERROR");
  });

  it("400 on negative unit price", async () => {
    const { token } = await seedAuthed("OWNER");
    const res = await request(app)
      .post("/invoices")
      .set("Authorization", `Bearer ${token}`)
      .send({
        ...minimalBody,
        lines: [{ description: "x", quantity: "1", unitPriceCents: -100, taxRatePercent: 0 }],
      });
    expect(res.status).toBe(400);
  });
});

describe("PATCH /invoices/:id on DRAFT", () => {
  it("updates lines and totals; number is unchanged", async () => {
    const { token } = await seedAuthed("OWNER");
    const cre = await request(app)
      .post("/invoices")
      .set("Authorization", `Bearer ${token}`)
      .send(minimalBody);
    const original = cre.body.data;

    const upd = await request(app)
      .patch(`/invoices/${original.id}`)
      .set("Authorization", `Bearer ${token}`)
      .send({
        notes: "Promo applied",
        lines: [
          { description: "Annual plan", quantity: "1", unitPriceCents: 80_000_00, taxRatePercent: 18 },
        ],
      });
    expect(upd.status).toBe(200);
    expect(upd.body.data.number).toBe(original.number);
    expect(upd.body.data.subtotalCents).toBe(8_000_000);
    expect(upd.body.data.notes).toBe("Promo applied");

    // No audit row written for DRAFT edits.
    const audits = await rawPrisma().invoiceAuditLog.findMany({
      where: { invoiceId: original.id },
    });
    expect(audits).toHaveLength(0);
  });
});

describe("DELETE /invoices/:id", () => {
  it("ADMIN can delete a DRAFT invoice", async () => {
    const { token } = await seedAuthed("ADMIN");
    const cre = await request(app)
      .post("/invoices")
      .set("Authorization", `Bearer ${token}`)
      .send(minimalBody);
    const res = await request(app)
      .delete(`/invoices/${cre.body.data.id}`)
      .set("Authorization", `Bearer ${token}`);
    expect(res.status).toBe(204);
  });

  it("Deleting a SENT invoice → 409 INVOICE_NOT_DRAFT", async () => {
    const { token } = await seedAuthed("ADMIN");
    const cre = await request(app)
      .post("/invoices")
      .set("Authorization", `Bearer ${token}`)
      .send(minimalBody);
    await rawPrisma().invoice.update({
      where: { id: cre.body.data.id },
      data: { status: "SENT", sentAt: new Date() },
    });
    const res = await request(app)
      .delete(`/invoices/${cre.body.data.id}`)
      .set("Authorization", `Bearer ${token}`);
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe("INVOICE_NOT_DRAFT");
  });

  it("MEMBER cannot delete — 403 FORBIDDEN", async () => {
    const { token: ownerToken, tenantId } = await seedAuthed("OWNER");
    const member = await rawPrisma().user.create({
      data: {
        tenantId,
        email: "m@example.com",
        passwordHash: "x",
        role: "MEMBER",
        isVerified: true,
      },
    });
    const memberToken = signAccess({
      sub: member.id,
      tenantId,
      role: "MEMBER",
    });
    const cre = await request(app)
      .post("/invoices")
      .set("Authorization", `Bearer ${ownerToken}`)
      .send(minimalBody);
    const res = await request(app)
      .delete(`/invoices/${cre.body.data.id}`)
      .set("Authorization", `Bearer ${memberToken}`);
    expect(res.status).toBe(403);
  });
});
