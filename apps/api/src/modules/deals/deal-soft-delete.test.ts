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
  return {
    tenantId: t.tenantId,
    userId: t.userId,
    token: signAccess({ sub: t.userId, tenantId: t.tenantId, role: "OWNER" }),
  };
}

async function seedContact(tenantId: string, userId: string): Promise<string> {
  const c = await rawPrisma().contact.create({
    data: {
      tenantId,
      name: "Wile E. Coyote",
      email: "wile@example.com",
      createdByUserId: userId,
    },
  });
  return c.id;
}

async function getStage(tenantId: string): Promise<string> {
  const s = await rawPrisma().dealStage.findFirst({
    where: { tenantId, name: "Qualified" },
  });
  return s!.id;
}

async function createDeal(
  token: string,
  contactId: string,
  stageId: string,
  title = "Annual contract",
): Promise<string> {
  const res = await request(app)
    .post("/deals")
    .set("Authorization", `Bearer ${token}`)
    .send({ title, valueCents: 1_000_000, stageId, contactId });
  if (res.status !== 201) throw new Error(`createDeal failed: ${res.status}`);
  return res.body.data.id as string;
}

describe("Story 10.2 — soft delete + restore for deals", () => {
  it("DELETE soft-deletes; default list excludes; ?includeDeleted=true (admin) shows", async () => {
    const { tenantId, userId, token } = await seedAuthed();
    const contactId = await seedContact(tenantId, userId);
    const stageId = await getStage(tenantId);
    const id = await createDeal(token, contactId, stageId, "Trash this");
    await createDeal(token, contactId, stageId, "Keep this");

    await request(app)
      .delete(`/deals/${id}`)
      .set("Authorization", `Bearer ${token}`);

    const def = await request(app)
      .get("/deals")
      .set("Authorization", `Bearer ${token}`);
    expect(def.body.meta.total).toBe(1);

    const trash = await request(app)
      .get("/deals?includeDeleted=true")
      .set("Authorization", `Bearer ${token}`);
    expect(trash.body.meta.total).toBe(2);
    const deleted = (trash.body.data as Array<{ id: string; deletedAt: string | null }>)
      .find((r) => r.id === id);
    expect(deleted!.deletedAt).not.toBeNull();
  });

  it("restore round-trip", async () => {
    const { tenantId, userId, token } = await seedAuthed();
    const contactId = await seedContact(tenantId, userId);
    const stageId = await getStage(tenantId);
    const id = await createDeal(token, contactId, stageId, "Round trip");
    await request(app)
      .delete(`/deals/${id}`)
      .set("Authorization", `Bearer ${token}`);

    const restored = await request(app)
      .post(`/deals/${id}/restore`)
      .set("Authorization", `Bearer ${token}`);
    expect(restored.status).toBe(200);
    expect(restored.body.data.deletedAt).toBeNull();
  });
});
