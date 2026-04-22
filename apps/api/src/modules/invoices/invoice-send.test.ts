import { describe, it, expect } from "vitest";
import request from "supertest";
import { createApp } from "../../app.js";
import { rawPrisma } from "../../shared/db-escape.js";
import { createWithOwner } from "../tenants/repo.js";
import { signAccess } from "../../shared/jwt.js";
import { drainEmailOutbox, memoryTransport } from "../../test/setup.js";

const app = createApp();

async function seedAuthed(): Promise<{ tenantId: string; token: string }> {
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
    data: { gstin: "27ABCDE1234F1Z5" },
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

const bodyWithEmail = {
  customerSnapshot: { name: "Acme Customer", email: "billing@acme.test" },
  issueDate: "2026-04-22",
  currency: "INR",
  lines: [
    { description: "Annual plan", quantity: "1", unitPriceCents: 100_000_00, taxRatePercent: 18 },
  ],
};

const bodyWithoutEmail = {
  customerSnapshot: { name: "Walk-in Customer" },
  issueDate: "2026-04-22",
  currency: "INR",
  lines: [
    { description: "One-off", quantity: "1", unitPriceCents: 1_000_00, taxRatePercent: 18 },
  ],
};

describe("POST /invoices/:id/send — happy path", () => {
  it(
    "DRAFT → SENT atomically; outbox row carries the PDF; drain delivers to customer email",
    async () => {
      const { token, tenantId } = await seedAuthed();
      const cre = await request(app)
        .post("/invoices")
        .set("Authorization", `Bearer ${token}`)
        .send(bodyWithEmail);
      expect(cre.body.data.status).toBe("DRAFT");

      const send = await request(app)
        .post(`/invoices/${cre.body.data.id}/send`)
        .set("Authorization", `Bearer ${token}`);

      expect(send.status).toBe(200);
      expect(send.body.data.status).toBe("SENT");
      expect(send.body.data.sentAt).not.toBeNull();
      expect(send.body.data.number).toBe(cre.body.data.number);

      // Outbox row exists with PDF on the payload.
      const outbox = await rawPrisma().emailOutbox.findMany({
        where: { toAddress: "billing@acme.test" },
      });
      expect(outbox).toHaveLength(1);
      const payload = outbox[0]!.payload as Record<string, unknown>;
      expect(payload.invoiceNumber).toBe(cre.body.data.number);
      const attachments = payload.__attachments as Array<{
        filename: string;
        contentType: string;
        contentBase64: string;
      }>;
      expect(attachments).toHaveLength(1);
      expect(attachments[0]!.contentType).toBe("application/pdf");
      expect(attachments[0]!.filename).toBe(`${cre.body.data.number}.pdf`);
      expect(attachments[0]!.contentBase64.length).toBeGreaterThan(1000);

      // Drain → memory transport receives the email + decoded attachment.
      await drainEmailOutbox();
      const last = memoryTransport.sent.at(-1)!;
      expect(last.template).toBe("invoice-sent");
      expect(last.to).toBe("billing@acme.test");
      expect(last.attachments).toHaveLength(1);
      expect(last.attachments![0]!.contentType).toBe("application/pdf");
      expect(last.attachments![0]!.content.subarray(0, 4).toString("ascii")).toBe(
        "%PDF",
      );

      // Confirm the row in DB matches the response.
      const row = await rawPrisma().invoice.findUnique({
        where: { id: cre.body.data.id },
        select: { status: true, sentAt: true, tenantId: true },
      });
      expect(row?.status).toBe("SENT");
      expect(row?.tenantId).toBe(tenantId);
    },
    30_000,
  );
});

describe("POST /invoices/:id/send — guards", () => {
  it("already-SENT → 409 INVOICE_ALREADY_SENT", async () => {
    const { token } = await seedAuthed();
    const cre = await request(app)
      .post("/invoices")
      .set("Authorization", `Bearer ${token}`)
      .send(bodyWithEmail);
    await request(app)
      .post(`/invoices/${cre.body.data.id}/send`)
      .set("Authorization", `Bearer ${token}`);

    const second = await request(app)
      .post(`/invoices/${cre.body.data.id}/send`)
      .set("Authorization", `Bearer ${token}`);
    expect(second.status).toBe(409);
    expect(second.body.error.code).toBe("INVOICE_ALREADY_SENT");
  }, 30_000);

  it("customer with no email → 422 CUSTOMER_EMAIL_REQUIRED + status stays DRAFT", async () => {
    const { token } = await seedAuthed();
    const cre = await request(app)
      .post("/invoices")
      .set("Authorization", `Bearer ${token}`)
      .send(bodyWithoutEmail);

    const res = await request(app)
      .post(`/invoices/${cre.body.data.id}/send`)
      .set("Authorization", `Bearer ${token}`);
    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe("CUSTOMER_EMAIL_REQUIRED");

    const row = await rawPrisma().invoice.findUnique({
      where: { id: cre.body.data.id },
      select: { status: true, sentAt: true },
    });
    expect(row?.status).toBe("DRAFT");
    expect(row?.sentAt).toBeNull();

    // No outbox row written.
    const outbox = await rawPrisma().emailOutbox.count();
    expect(outbox).toBe(0);
  });

  it("404 cross-tenant", async () => {
    const a = await seedAuthed();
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
      .send(bodyWithEmail);

    const res = await request(app)
      .post(`/invoices/${cre.body.data.id}/send`)
      .set("Authorization", `Bearer ${a.token}`);
    expect(res.status).toBe(404);
  });
});
