import { describe, it, expect } from "vitest";
import request from "supertest";
import { createApp } from "../../app.js";
import { rawPrisma } from "../../shared/db-escape.js";
import { createWithOwner } from "../tenants/repo.js";
import { signAccess } from "../../shared/jwt.js";

const app = createApp();

async function seedOwner(orgName: string): Promise<{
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
    data: { isVerified: true, role: "OWNER" },
  });
  // Story 4.2 — issuing invoices requires a tenant GSTIN.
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
      role: "OWNER",
    }),
  };
}

const body = (issueDate = "2026-04-22") => ({
  customerSnapshot: { name: "Customer" },
  issueDate,
  currency: "INR",
  lines: [{ description: "x", quantity: "1", unitPriceCents: 10_000, taxRatePercent: 0 }],
});

async function postInvoice(token: string, issueDate?: string) {
  return request(app)
    .post("/invoices")
    .set("Authorization", `Bearer ${token}`)
    .send(body(issueDate));
}

describe("Invoice numbering — serial", () => {
  it("first 3 invoices for a tenant are INV-2026-0001/0002/0003", async () => {
    const { token } = await seedOwner("Acme");
    const a = await postInvoice(token);
    const b = await postInvoice(token);
    const c = await postInvoice(token);
    expect(a.body.data.number).toBe("INV-2026-0001");
    expect(b.body.data.number).toBe("INV-2026-0002");
    expect(c.body.data.number).toBe("INV-2026-0003");
  });

  it("a new tenant starts at 0001 independently", async () => {
    const a = await seedOwner("Alpha");
    const b = await seedOwner("Bravo");
    await postInvoice(a.token);
    await postInvoice(a.token);
    const bsFirst = await postInvoice(b.token);
    expect(bsFirst.body.data.number).toBe("INV-2026-0001");
  });
});

describe("Invoice numbering — concurrency", () => {
  it("Promise.all of 25 concurrent creates yields 25 distinct sequential numbers", async () => {
    const { token } = await seedOwner("Acme");
    const responses = await Promise.all(
      Array.from({ length: 25 }, () => postInvoice(token)),
    );
    for (const r of responses) {
      expect(r.status).toBe(201);
    }
    const numbers = responses.map((r) => r.body.data.number as string);
    const unique = new Set(numbers);
    expect(unique.size).toBe(25);

    // Sequence numbers should cover 1..25 exactly (no duplicates, no gaps for
    // a clean concurrent burst).
    const seqs = responses
      .map((r) => r.body.data.numberSeq as number)
      .sort((x, y) => x - y);
    expect(seqs[0]).toBe(1);
    expect(seqs.at(-1)).toBe(25);
    expect(seqs).toEqual(Array.from({ length: 25 }, (_, i) => i + 1));
  });
});
