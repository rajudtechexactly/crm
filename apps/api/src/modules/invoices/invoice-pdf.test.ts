import { describe, it, expect } from "vitest";
import request from "supertest";
import { createApp } from "../../app.js";
import { rawPrisma } from "../../shared/db-escape.js";
import { createWithOwner } from "../tenants/repo.js";
import { signAccess } from "../../shared/jwt.js";

const app = createApp();

async function seedAuthedWithLogo(): Promise<{
  tenantId: string;
  token: string;
}> {
  const db = rawPrisma();
  const created = await db.$transaction((tx) =>
    createWithOwner(tx, {
      orgName: "Acme",
      email: "owner@example.com",
      password: "Aa1bcdefghij",
    }),
  );
  await db.user.update({
    where: { id: created.userId },
    data: { isVerified: true, role: "OWNER" },
  });
  await db.tenant.update({
    where: { id: created.tenantId },
    data: {
      gstin: "27ABCDE1234F1Z5",
      // No real Cloudinary URL — `@react-pdf/renderer` is allowed to fail to
      // fetch external images during tests; the renderer absorbs that and
      // produces a valid PDF without the image. The point of asserting
      // logoUrl is to confirm the render path takes a different branch.
      logoUrl: "https://example.test/logo.png",
    },
  });
  return {
    tenantId: created.tenantId,
    token: signAccess({
      sub: created.userId,
      tenantId: created.tenantId,
      role: "OWNER",
    }),
  };
}

const minimalBody = {
  customerSnapshot: {
    name: "Acme Customer",
    email: "billing@acme.test",
    address: "123 MG Road, Pune",
    gstin: "27ABCDE1234F1Z5",
  },
  issueDate: "2026-04-22",
  dueDate: "2026-05-22",
  currency: "INR",
  notes: "Payment within 30 days.",
  lines: [
    { description: "Annual plan", quantity: "1", unitPriceCents: 100_000_00, taxRatePercent: 18 },
  ],
};

describe("GET /invoices/:id/pdf", () => {
  it(
    "streams a real PDF (>1KB) with application/pdf",
    async () => {
      const { token } = await seedAuthedWithLogo();
      const cre = await request(app)
        .post("/invoices")
        .set("Authorization", `Bearer ${token}`)
        .send(minimalBody);

      const res = await request(app)
        .get(`/invoices/${cre.body.data.id}/pdf`)
        .set("Authorization", `Bearer ${token}`)
        .buffer(true)
        .parse((response, callback) => {
          const chunks: Buffer[] = [];
          response.on("data", (chunk) => chunks.push(chunk as Buffer));
          response.on("end", () => callback(null, Buffer.concat(chunks)));
        });

      expect(res.status).toBe(200);
      expect(res.headers["content-type"]).toBe("application/pdf");
      expect(res.headers["content-disposition"]).toMatch(
        /^inline; filename="INV-\d{4}-\d{4}\.pdf"$/,
      );
      const body = res.body as Buffer;
      expect(body.length).toBeGreaterThan(1000);
      // PDFs start with %PDF-1.x
      expect(body.subarray(0, 4).toString("ascii")).toBe("%PDF");
    },
    30_000,
  );

  it("404 cross-tenant — tenant A cannot fetch tenant B's PDF", async () => {
    const a = await seedAuthedWithLogo();
    // Build B + an invoice
    const dbB = rawPrisma();
    const b = await dbB.$transaction((tx) =>
      createWithOwner(tx, {
        orgName: "Bravo",
        email: "owner-b@example.com",
        password: "Aa1bcdefghij",
      }),
    );
    await dbB.user.update({
      where: { id: b.userId },
      data: { isVerified: true, role: "OWNER" },
    });
    await dbB.tenant.update({
      where: { id: b.tenantId },
      data: { gstin: "29ABCDE1234F1Z5" },
    });
    const bToken = signAccess({
      sub: b.userId,
      tenantId: b.tenantId,
      role: "OWNER",
    });
    const cre = await request(app)
      .post("/invoices")
      .set("Authorization", `Bearer ${bToken}`)
      .send(minimalBody);

    const res = await request(app)
      .get(`/invoices/${cre.body.data.id}/pdf`)
      .set("Authorization", `Bearer ${a.token}`);
    expect(res.status).toBe(404);
  });
});
