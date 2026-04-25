import { describe, it, expect } from "vitest";
import request from "supertest";
import { createApp } from "../app.js";
import { rawPrisma } from "./db-escape.js";
import { signAccess } from "./jwt.js";
import { createWithOwner } from "../modules/tenants/repo.js";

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
  return {
    tenantId: t.tenantId,
    userId: t.userId,
    token: signAccess({ sub: t.userId, tenantId: t.tenantId, role: "OWNER" }),
  };
}

// Story 10.2 — extension auto-filter behavior. Tested via HTTP since direct
// `prisma()` calls in vitest interact awkwardly with AsyncLocalStorage propagation
// across PrismaPromise resolution. The HTTP path already exercises the same
// extension code through `requireTenant` middleware.

describe("Story 10.2 — soft-delete extension auto-filter", () => {
  it("default scope: a soft-deleted lead is hidden from the standard list endpoint", async () => {
    const { userId, token } = await seedAuthed();
    const create = await request(app)
      .post("/leads")
      .set("Authorization", `Bearer ${token}`)
      .send({ name: "Hidden by auto-filter" });
    const id = create.body.data.id as string;
    // Stamp deletedAt directly via the raw client (bypasses extension for setup).
    await rawPrisma().lead.update({
      where: { id },
      data: { deletedAt: new Date(), deletedByUserId: userId },
    });

    const list = await request(app)
      .get("/leads")
      .set("Authorization", `Bearer ${token}`);
    expect(list.status).toBe(200);
    expect(
      (list.body.data as Array<{ id: string }>).find((r) => r.id === id),
    ).toBeUndefined();
  });

  it("inside runIncludeDeleted (via ?includeDeleted=true): the deleted row reappears", async () => {
    const { userId, token } = await seedAuthed();
    const create = await request(app)
      .post("/leads")
      .set("Authorization", `Bearer ${token}`)
      .send({ name: "Surfaces in trash" });
    const id = create.body.data.id as string;
    await rawPrisma().lead.update({
      where: { id },
      data: { deletedAt: new Date(), deletedByUserId: userId },
    });

    const trash = await request(app)
      .get("/leads?includeDeleted=true")
      .set("Authorization", `Bearer ${token}`);
    expect(trash.status).toBe(200);
    expect(
      (trash.body.data as Array<{ id: string }>).find((r) => r.id === id),
    ).toBeDefined();
  });

  it("auto-filter does NOT touch non-soft-deletable models (e.g. Invoice still queryable normally)", async () => {
    // Smoke: hitting /invoices with no rows should return an empty list, not
    // an error from a missing `deletedAt` column on `invoices` (the table
    // doesn't have one because Invoice isn't in SOFT_DELETABLE_MODELS).
    const { token } = await seedAuthed();
    const list = await request(app)
      .get("/invoices")
      .set("Authorization", `Bearer ${token}`);
    expect(list.status).toBe(200);
    expect(list.body.data).toEqual([]);
  });
});
