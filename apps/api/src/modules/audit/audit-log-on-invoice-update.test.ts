import { describe, it, expect } from "vitest";
import request from "supertest";
import { createApp } from "../../app.js";
import { rawPrisma } from "../../shared/db-escape.js";
import { signAccess } from "../../shared/jwt.js";
import { createWithOwner } from "../tenants/repo.js";

const app = createApp();

async function seedAuthed() {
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

async function createDraft(token: string): Promise<string> {
  const res = await request(app)
    .post("/invoices")
    .set("Authorization", `Bearer ${token}`)
    .send(minimalBody);
  if (res.status !== 201) throw new Error(`createInvoice failed: ${res.status}`);
  return res.body.data.id as string;
}

describe("AC1 — invoice UPDATE writes generic audit_log row with diff", () => {
  it("PATCH changing notes + dueDate → exactly one audit row, diff contains both fields", async () => {
    const { tenantId, userId, token } = await seedAuthed();
    const id = await createDraft(token);

    const res = await request(app)
      .patch(`/invoices/${id}`)
      .set("Authorization", `Bearer ${token}`)
      .send({ notes: "Pay by Friday", dueDate: "2026-05-01" });
    expect(res.status).toBe(200);

    const audits = await rawPrisma().auditLog.findMany({
      where: { tenantId, entityType: "INVOICE", entityId: id, action: "UPDATED" },
    });
    expect(audits).toHaveLength(1);
    const row = audits[0]!;
    expect(row.actorUserId).toBe(userId);
    expect(row.actorRole).toBe("OWNER");
    const diff = row.diff as Record<string, { from: unknown; to: unknown }>;
    expect(Object.keys(diff).sort()).toEqual(["dueDate", "notes"]);
    expect(diff.notes).toEqual({ from: null, to: "Pay by Friday" });
    expect(diff.dueDate!.from).toBeNull();
    expect(diff.dueDate!.to).toContain("2026-05-01");
  });

  it("no-op edit (same notes value) → no audit row written", async () => {
    const { tenantId, token } = await seedAuthed();
    const id = await createDraft(token);

    // First PATCH to set the notes; this DOES write one audit row.
    await request(app)
      .patch(`/invoices/${id}`)
      .set("Authorization", `Bearer ${token}`)
      .send({ notes: "stable" });

    const before = await rawPrisma().auditLog.count({
      where: { tenantId, entityType: "INVOICE", entityId: id },
    });
    expect(before).toBe(1);

    // Second PATCH with the same notes value → no diff, no audit row.
    await request(app)
      .patch(`/invoices/${id}`)
      .set("Authorization", `Bearer ${token}`)
      .send({ notes: "stable" });

    const after = await rawPrisma().auditLog.count({
      where: { tenantId, entityType: "INVOICE", entityId: id },
    });
    expect(after).toBe(1);
  });
});
