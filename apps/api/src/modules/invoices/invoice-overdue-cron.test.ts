import { describe, it, expect } from "vitest";
import { rawPrisma } from "../../shared/db-escape.js";
import { createWithOwner } from "../tenants/repo.js";
import { processOverdueBatch } from "./overdue.js";

async function seedTenant(orgName: string): Promise<{
  tenantId: string;
  userId: string;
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
  await db.tenant.update({
    where: { id: created.tenantId },
    data: { gstin: "27ABCDE1234F1Z5" },
  });
  return { tenantId: created.tenantId, userId: created.userId };
}

const yesterday = new Date(Date.UTC(2026, 0, 1));
const tomorrow = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);

async function makeInvoice(args: {
  tenantId: string;
  userId: string;
  status: "DRAFT" | "SENT" | "PAID" | "OVERDUE" | "CANCELLED";
  dueDate: Date | null;
  numberSeq: number;
}): Promise<string> {
  const row = await rawPrisma().invoice.create({
    data: {
      tenantId: args.tenantId,
      number: `INV-2026-${String(args.numberSeq).padStart(4, "0")}`,
      numberSeq: args.numberSeq,
      year: 2026,
      status: args.status,
      customerSnapshot: { name: "C" },
      issueDate: new Date(Date.UTC(2026, 0, 1)),
      dueDate: args.dueDate,
      currency: "INR",
      subtotalCents: 100_000n,
      taxCents: 18_000n,
      totalCents: 118_000n,
      taxType: "INTRA_STATE",
      tenantStateCode: "27",
      createdByUserId: args.userId,
    },
  });
  return row.id;
}

describe("processOverdueBatch", () => {
  it("flips SENT past-due to OVERDUE and leaves the rest alone", async () => {
    const t = await seedTenant("Acme");

    const sentPastDue = await makeInvoice({
      ...t,
      status: "SENT",
      dueDate: yesterday,
      numberSeq: 1,
    });
    const sentNotYetDue = await makeInvoice({
      ...t,
      status: "SENT",
      dueDate: tomorrow,
      numberSeq: 2,
    });
    const sentNoDueDate = await makeInvoice({
      ...t,
      status: "SENT",
      dueDate: null,
      numberSeq: 3,
    });
    const paidPastDue = await makeInvoice({
      ...t,
      status: "PAID",
      dueDate: yesterday,
      numberSeq: 4,
    });
    const cancelledPastDue = await makeInvoice({
      ...t,
      status: "CANCELLED",
      dueDate: yesterday,
      numberSeq: 5,
    });
    const draftPastDue = await makeInvoice({
      ...t,
      status: "DRAFT",
      dueDate: yesterday,
      numberSeq: 6,
    });

    const result = await processOverdueBatch();
    expect(result.flipped).toBe(1);

    const after = await rawPrisma().invoice.findMany({
      where: {
        id: {
          in: [
            sentPastDue,
            sentNotYetDue,
            sentNoDueDate,
            paidPastDue,
            cancelledPastDue,
            draftPastDue,
          ],
        },
      },
      select: { id: true, status: true },
    });
    const byId = new Map(after.map((r) => [r.id, r.status]));
    expect(byId.get(sentPastDue)).toBe("OVERDUE");
    expect(byId.get(sentNotYetDue)).toBe("SENT");
    expect(byId.get(sentNoDueDate)).toBe("SENT");
    expect(byId.get(paidPastDue)).toBe("PAID");
    expect(byId.get(cancelledPastDue)).toBe("CANCELLED");
    expect(byId.get(draftPastDue)).toBe("DRAFT");
  });

  it("sweeps across tenants in one statement", async () => {
    const a = await seedTenant("Alpha");
    const b = await seedTenant("Bravo");
    await makeInvoice({ ...a, status: "SENT", dueDate: yesterday, numberSeq: 1 });
    await makeInvoice({ ...b, status: "SENT", dueDate: yesterday, numberSeq: 1 });

    const result = await processOverdueBatch();
    expect(result.flipped).toBe(2);

    const counts = await Promise.all(
      [a.tenantId, b.tenantId].map((t) =>
        rawPrisma().invoice.count({
          where: { tenantId: t, status: "OVERDUE" },
        }),
      ),
    );
    expect(counts).toEqual([1, 1]);
  });

  it("returns 0 when nothing matches", async () => {
    await seedTenant("Acme");
    const result = await processOverdueBatch();
    expect(result.flipped).toBe(0);
  });

  it("is safe to run twice — second call is a no-op", async () => {
    const t = await seedTenant("Acme");
    await makeInvoice({
      ...t,
      status: "SENT",
      dueDate: yesterday,
      numberSeq: 1,
    });
    await processOverdueBatch();
    const second = await processOverdueBatch();
    expect(second.flipped).toBe(0);
  });
});
