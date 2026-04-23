import { describe, it, expect } from "vitest";
import request from "supertest";
import { createApp } from "../../app.js";
import { rawPrisma } from "../../shared/db-escape.js";
import { createWithOwner } from "../tenants/repo.js";
import { signAccess } from "../../shared/jwt.js";
import { _markSentForTest } from "./service.js";

const app = createApp();

async function seed(): Promise<{ token: string; userId: string }> {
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
    userId: created.userId,
    token: signAccess({
      sub: created.userId,
      tenantId: created.tenantId,
      role: "OWNER",
    }),
  };
}

const body = {
  customerSnapshot: { name: "Customer One" },
  issueDate: "2026-04-22",
  currency: "INR",
  lines: [{ description: "x", quantity: "1", unitPriceCents: 100_000, taxRatePercent: 18 }],
};

describe("PATCH /invoices/:id on SENT writes an audit row", () => {
  it("EDITED_AFTER_SENT row captures actor + diff; number unchanged", async () => {
    const { token, userId } = await seed();
    const cre = await request(app)
      .post("/invoices")
      .set("Authorization", `Bearer ${token}`)
      .send(body);
    const original = cre.body.data;

    await _markSentForTest(original.id);

    const upd = await request(app)
      .patch(`/invoices/${original.id}`)
      .set("Authorization", `Bearer ${token}`)
      .send({
        notes: "Customer asked for a discount",
        lines: [
          { description: "x", quantity: "1", unitPriceCents: 80_000, taxRatePercent: 18 },
        ],
      });
    expect(upd.status).toBe(200);
    expect(upd.body.data.number).toBe(original.number);
    expect(upd.body.data.subtotalCents).toBe(80_000);

    const audits = await rawPrisma().invoiceAuditLog.findMany({
      where: { invoiceId: original.id },
    });
    expect(audits).toHaveLength(1);
    expect(audits[0]!.action).toBe("EDITED_AFTER_SENT");
    expect(audits[0]!.actorUserId).toBe(userId);
    const diff = audits[0]!.diff as Record<string, unknown>;
    expect(diff.notes).toBeDefined();
    expect(diff.totals).toBeDefined();
  });

  it("a second SENT-edit appends another audit row", async () => {
    const { token } = await seed();
    const cre = await request(app)
      .post("/invoices")
      .set("Authorization", `Bearer ${token}`)
      .send(body);
    await _markSentForTest(cre.body.data.id);
    await request(app)
      .patch(`/invoices/${cre.body.data.id}`)
      .set("Authorization", `Bearer ${token}`)
      .send({ notes: "first edit" });
    await request(app)
      .patch(`/invoices/${cre.body.data.id}`)
      .set("Authorization", `Bearer ${token}`)
      .send({ notes: "second edit" });

    const audits = await rawPrisma().invoiceAuditLog.findMany({
      where: { invoiceId: cre.body.data.id },
    });
    expect(audits).toHaveLength(2);
  });
});
