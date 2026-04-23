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
  await db.tenant.update({
    where: { id: created.tenantId },
    data: { gstin: "27ABCDE1234F1Z5" },
  });
  return {
    tenantId: created.tenantId,
    userId: created.userId,
    token: signAccess({
      sub: created.userId,
      tenantId: created.tenantId,
      role,
    }),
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

async function createInvoice(token: string): Promise<string> {
  const res = await request(app)
    .post("/invoices")
    .set("Authorization", `Bearer ${token}`)
    .send(minimalBody);
  return res.body.data.id as string;
}

async function setStatus(
  id: string,
  status: "DRAFT" | "SENT" | "PAID" | "OVERDUE" | "CANCELLED",
): Promise<void> {
  await rawPrisma().invoice.update({ where: { id }, data: { status } });
}

describe("POST /invoices/:id/cancel — happy paths", () => {
  it.each(["DRAFT", "SENT", "OVERDUE"] as const)(
    "%s → CANCELLED",
    async (start) => {
      const { token } = await seedAuthed("ADMIN");
      const id = await createInvoice(token);
      if (start !== "DRAFT") await setStatus(id, start);

      const res = await request(app)
        .post(`/invoices/${id}/cancel`)
        .set("Authorization", `Bearer ${token}`);
      expect(res.status).toBe(200);
      expect(res.body.data.status).toBe("CANCELLED");
      // Number unchanged.
      const row = await rawPrisma().invoice.findUnique({ where: { id } });
      expect(row?.status).toBe("CANCELLED");
    },
  );
});

describe("POST /invoices/:id/cancel — guards", () => {
  it("PAID → 409 INVOICE_CANNOT_CANCEL_PAID", async () => {
    const { token } = await seedAuthed("ADMIN");
    const id = await createInvoice(token);
    await setStatus(id, "PAID");
    const res = await request(app)
      .post(`/invoices/${id}/cancel`)
      .set("Authorization", `Bearer ${token}`);
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe("INVOICE_CANNOT_CANCEL_PAID");
  });

  it("already CANCELLED → 409 INVOICE_ALREADY_CANCELLED", async () => {
    const { token } = await seedAuthed("ADMIN");
    const id = await createInvoice(token);
    await setStatus(id, "CANCELLED");
    const res = await request(app)
      .post(`/invoices/${id}/cancel`)
      .set("Authorization", `Bearer ${token}`);
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe("INVOICE_ALREADY_CANCELLED");
  });

  it("MEMBER cannot cancel — 403", async () => {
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
    const id = await createInvoice(ownerToken);
    const res = await request(app)
      .post(`/invoices/${id}/cancel`)
      .set("Authorization", `Bearer ${memberToken}`);
    expect(res.status).toBe(403);
  });

  it("404 cross-tenant", async () => {
    const a = await seedAuthed("ADMIN", "Alpha");
    const b = await seedAuthed("ADMIN", "Bravo");
    const id = await createInvoice(b.token);
    const res = await request(app)
      .post(`/invoices/${id}/cancel`)
      .set("Authorization", `Bearer ${a.token}`);
    expect(res.status).toBe(404);
  });
});

describe("PATCH on CANCELLED invoice", () => {
  it("→ 409 INVOICE_CANCELLED; no change persisted", async () => {
    const { token } = await seedAuthed("ADMIN");
    const id = await createInvoice(token);
    await setStatus(id, "CANCELLED");

    const res = await request(app)
      .patch(`/invoices/${id}`)
      .set("Authorization", `Bearer ${token}`)
      .send({ notes: "hijacked" });
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe("INVOICE_CANCELLED");

    const row = await rawPrisma().invoice.findUnique({ where: { id } });
    expect(row?.notes).toBeNull();
  });
});
