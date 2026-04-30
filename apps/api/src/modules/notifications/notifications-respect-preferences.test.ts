import { describe, it, expect } from "vitest";
import request from "supertest";
import bcrypt from "bcryptjs";
import { createApp } from "../../app.js";
import { rawPrisma } from "../../shared/db-escape.js";
import { signAccess } from "../../shared/jwt.js";
import { createWithOwner } from "../tenants/repo.js";
import { memoryTransport } from "../../test/setup.js";
import { flushPaymentReceivedEvents } from "./test-helpers.js";

const app = createApp();

async function seedTenantWithTwoAdmins(): Promise<{
  tenantId: string;
  ownerId: string;
  ownerEmail: string;
  adminId: string;
  adminEmail: string;
  ownerToken: string;
}> {
  const t = await rawPrisma().$transaction((tx) =>
    createWithOwner(tx, {
      orgName: "Acme",
      email: "owner@acme.test",
      password: "Aa1bcdefghij",
    }),
  );
  await rawPrisma().user.update({
    where: { id: t.userId },
    data: { isVerified: true, role: "OWNER" },
  });
  await rawPrisma().tenant.update({
    where: { id: t.tenantId },
    data: { gstin: "27ABCDE1234F1Z5" },
  });
  const passwordHash = await bcrypt.hash("Aa1bcdefghij", 4);
  const admin = await rawPrisma().user.create({
    data: {
      tenantId: t.tenantId,
      email: "admin@acme.test",
      passwordHash,
      role: "ADMIN",
      isVerified: true,
    },
  });
  return {
    tenantId: t.tenantId,
    ownerId: t.userId,
    ownerEmail: "owner@acme.test",
    adminId: admin.id,
    adminEmail: "admin@acme.test",
    ownerToken: signAccess({ sub: t.userId, tenantId: t.tenantId, role: "OWNER" }),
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

async function payInFull(token: string, invoiceId: string, totalCents: bigint) {
  const res = await request(app)
    .post(`/invoices/${invoiceId}/payments`)
    .set("Authorization", `Bearer ${token}`)
    .send({
      amountCents: Number(totalCents),
      method: "UPI",
      paidAt: "2026-04-23T10:00:00.000Z",
    });
  if (res.status !== 201) throw new Error(`pay failed: ${res.status}`);
  return res.body.data;
}

describe("Story 9.5 — preferences gate fans out per-channel", () => {
  it("AC1: user with email:false → no invoice-paid email outbox row, in-app row STILL created", async () => {
    const { tenantId, ownerId, ownerEmail, ownerToken } = await seedTenantWithTwoAdmins();
    // Owner disables email for INVOICE_PAID.
    await rawPrisma().notificationPreference.create({
      data: {
        tenantId,
        userId: ownerId,
        eventType: "INVOICE_PAID",
        emailEnabled: false,
      },
    });

    const { id, totalCents } = await createSentInvoice(ownerToken);
    await payInFull(ownerToken, id, totalCents);
    await flushPaymentReceivedEvents();

    // No invoice-paid email for the owner.
    const ownerEmails = memoryTransport.sent.filter(
      (s) => s.template === "invoice-paid" && s.to === ownerEmail,
    );
    expect(ownerEmails).toHaveLength(0);

    // In-app row for the owner still exists.
    const ownerInApp = await rawPrisma().notification.findMany({
      where: { tenantId, userId: ownerId, type: "INVOICE_PAID" },
    });
    expect(ownerInApp).toHaveLength(1);
  });

  it("user with inApp:false (email default true) → no in-app row, email outbox row IS created", async () => {
    const { tenantId, ownerId, ownerEmail, ownerToken } = await seedTenantWithTwoAdmins();
    await rawPrisma().notificationPreference.create({
      data: {
        tenantId,
        userId: ownerId,
        eventType: "INVOICE_PAID",
        inAppEnabled: false,
      },
    });

    const { id, totalCents } = await createSentInvoice(ownerToken);
    await payInFull(ownerToken, id, totalCents);
    await flushPaymentReceivedEvents();

    const ownerInApp = await rawPrisma().notification.findMany({
      where: { tenantId, userId: ownerId, type: "INVOICE_PAID" },
    });
    expect(ownerInApp).toHaveLength(0);

    const ownerEmails = memoryTransport.sent.filter(
      (s) => s.template === "invoice-paid" && s.to === ownerEmail,
    );
    expect(ownerEmails).toHaveLength(1);
  });

  it("user with no prefs row (default) → BOTH in-app row AND email outbox row created", async () => {
    const { tenantId, ownerId, ownerEmail, ownerToken } = await seedTenantWithTwoAdmins();
    // No notificationPreference row inserted — defaults apply.

    const { id, totalCents } = await createSentInvoice(ownerToken);
    await payInFull(ownerToken, id, totalCents);
    await flushPaymentReceivedEvents();

    const ownerInApp = await rawPrisma().notification.findMany({
      where: { tenantId, userId: ownerId, type: "INVOICE_PAID" },
    });
    expect(ownerInApp).toHaveLength(1);

    const ownerEmails = memoryTransport.sent.filter(
      (s) => s.template === "invoice-paid" && s.to === ownerEmail,
    );
    expect(ownerEmails).toHaveLength(1);
    const payload = ownerEmails[0]!.payload as Record<string, unknown>;
    expect(payload.invoiceNumber).toMatch(/^INV-/);
    expect(payload.tenantName).toBe("Acme");
  });
});
