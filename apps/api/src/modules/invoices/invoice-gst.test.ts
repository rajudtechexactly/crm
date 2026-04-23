import { describe, it, expect } from "vitest";
import request from "supertest";
import { createApp } from "../../app.js";
import { rawPrisma } from "../../shared/db-escape.js";
import { createWithOwner } from "../tenants/repo.js";
import { signAccess } from "../../shared/jwt.js";
import { splitLineTax } from "./gst.js";

const app = createApp();

const MH_GSTIN = "27ABCDE1234F1Z5"; // Maharashtra
const KA_GSTIN = "29ABCDE1234F1Z5"; // Karnataka

async function seedOwnerWithGstin(
  orgName: string,
  gstin: string | null,
): Promise<{ tenantId: string; token: string }> {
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
    data: { isVerified: true, role: "OWNER" },
  });
  if (gstin) {
    await db.tenant.update({
      where: { id: created.tenantId },
      data: { gstin },
    });
  }
  return {
    tenantId: created.tenantId,
    token: signAccess({
      sub: created.userId,
      tenantId: created.tenantId,
      role: "OWNER",
    }),
  };
}

const baseBody = (customerGstin?: string) => ({
  customerSnapshot: {
    name: "Customer",
    ...(customerGstin ? { gstin: customerGstin } : {}),
  },
  issueDate: "2026-04-22",
  currency: "INR",
  // 1 × ₹1000 @ 18% → subtotal=100000c, tax=18000c
  lines: [
    { description: "Service", quantity: "1", unitPriceCents: 100_000, taxRatePercent: 18 },
  ],
});

describe("AC1 — intra-state (tenant 27 + customer 27)", () => {
  it("tax splits 9% CGST + 9% SGST; igst=0", async () => {
    const t = await seedOwnerWithGstin("Acme", MH_GSTIN);
    const res = await request(app)
      .post("/invoices")
      .set("Authorization", `Bearer ${t.token}`)
      .send(baseBody(MH_GSTIN));

    expect(res.status).toBe(201);
    const inv = res.body.data;
    expect(inv.taxType).toBe("INTRA_STATE");
    expect(inv.tenantStateCode).toBe("27");
    expect(inv.customerStateCode).toBe("27");
    expect(inv.taxCents).toBe(18000);
    expect(inv.cgstCents).toBe(9000);
    expect(inv.sgstCents).toBe(9000);
    expect(inv.igstCents).toBe(0);
    expect(inv.cgstCents + inv.sgstCents).toBe(inv.taxCents);
    // Per-line breakdown matches.
    expect(inv.lines[0].lineCgstCents).toBe(9000);
    expect(inv.lines[0].lineSgstCents).toBe(9000);
    expect(inv.lines[0].lineIgstCents).toBe(0);
  });
});

describe("AC2 — inter-state (tenant 27 + customer 29)", () => {
  it("tax becomes 18% IGST; cgst=sgst=0", async () => {
    const t = await seedOwnerWithGstin("Acme", MH_GSTIN);
    const res = await request(app)
      .post("/invoices")
      .set("Authorization", `Bearer ${t.token}`)
      .send(baseBody(KA_GSTIN));

    expect(res.status).toBe(201);
    const inv = res.body.data;
    expect(inv.taxType).toBe("INTER_STATE");
    expect(inv.customerStateCode).toBe("29");
    expect(inv.cgstCents).toBe(0);
    expect(inv.sgstCents).toBe(0);
    expect(inv.igstCents).toBe(18000);
    expect(inv.lines[0].lineIgstCents).toBe(18000);
  });
});

describe("AC3 — customer with no GSTIN defaults to tenant state (intra)", () => {
  it("falls back to CGST + SGST", async () => {
    const t = await seedOwnerWithGstin("Acme", MH_GSTIN);
    const res = await request(app)
      .post("/invoices")
      .set("Authorization", `Bearer ${t.token}`)
      .send(baseBody(/* customerGstin omitted */));

    expect(res.status).toBe(201);
    const inv = res.body.data;
    expect(inv.taxType).toBe("INTRA_STATE");
    expect(inv.tenantStateCode).toBe("27");
    expect(inv.customerStateCode).toBeNull();
    expect(inv.cgstCents).toBe(9000);
    expect(inv.sgstCents).toBe(9000);
    expect(inv.igstCents).toBe(0);
  });
});

describe("Tenant guard — issuing without a tenant GSTIN", () => {
  it("422 TENANT_STATE_REQUIRED with helpful message", async () => {
    const t = await seedOwnerWithGstin("Acme", null);
    const res = await request(app)
      .post("/invoices")
      .set("Authorization", `Bearer ${t.token}`)
      .send(baseBody(MH_GSTIN));
    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe("TENANT_STATE_REQUIRED");
    expect(res.body.error.message).toMatch(/GSTIN/i);
    const count = await rawPrisma().invoice.count({ where: { tenantId: t.tenantId } });
    expect(count).toBe(0);
  });
});

describe("Odd-paisa rounding (intra-state)", () => {
  it("99-paisa lineTax → cgst=50, sgst=49 (extra paisa to CGST)", () => {
    const split = splitLineTax(99n, "INTRA_STATE");
    expect(split.cgst).toBe(50n);
    expect(split.sgst).toBe(49n);
    expect(split.igst).toBe(0n);
    expect(split.cgst + split.sgst).toBe(99n);
  });

  it("does NOT split when INTER_STATE — full amount lands on igst", () => {
    const split = splitLineTax(99n, "INTER_STATE");
    expect(split.igst).toBe(99n);
    expect(split.cgst).toBe(0n);
    expect(split.sgst).toBe(0n);
  });
});

describe("PATCH recomputes the breakdown", () => {
  it("flipping customer GSTIN from 27 → 29 changes intra → inter", async () => {
    const t = await seedOwnerWithGstin("Acme", MH_GSTIN);
    const cre = await request(app)
      .post("/invoices")
      .set("Authorization", `Bearer ${t.token}`)
      .send(baseBody(MH_GSTIN));
    expect(cre.body.data.taxType).toBe("INTRA_STATE");

    const upd = await request(app)
      .patch(`/invoices/${cre.body.data.id}`)
      .set("Authorization", `Bearer ${t.token}`)
      .send({
        customerSnapshot: { name: "Customer", gstin: KA_GSTIN },
      });
    expect(upd.status).toBe(200);
    expect(upd.body.data.taxType).toBe("INTER_STATE");
    expect(upd.body.data.customerStateCode).toBe("29");
    expect(upd.body.data.igstCents).toBe(18000);
    expect(upd.body.data.cgstCents).toBe(0);
    expect(upd.body.data.sgstCents).toBe(0);
    // Number is unchanged.
    expect(upd.body.data.number).toBe(cre.body.data.number);
  });
});
