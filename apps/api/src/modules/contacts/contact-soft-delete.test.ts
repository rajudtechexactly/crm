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

async function createContact(token: string, name: string): Promise<string> {
  const res = await request(app)
    .post("/contacts")
    .set("Authorization", `Bearer ${token}`)
    .send({ name });
  if (res.status !== 201) throw new Error(`createContact failed: ${res.status}`);
  return res.body.data.id as string;
}

describe("Story 10.2 — soft delete + restore for contacts", () => {
  it("DELETE soft-deletes; default list excludes; ?includeDeleted=true (admin) shows", async () => {
    const { token } = await seedAuthed();
    const id = await createContact(token, "Trash this");
    await createContact(token, "Keep this");

    await request(app)
      .delete(`/contacts/${id}`)
      .set("Authorization", `Bearer ${token}`);

    const def = await request(app)
      .get("/contacts")
      .set("Authorization", `Bearer ${token}`);
    expect(def.body.meta.total).toBe(1);

    const trash = await request(app)
      .get("/contacts?includeDeleted=true")
      .set("Authorization", `Bearer ${token}`);
    expect(trash.body.meta.total).toBe(2);
    const deleted = (trash.body.data as Array<{ id: string; deletedAt: string | null }>)
      .find((r) => r.id === id);
    expect(deleted!.deletedAt).not.toBeNull();
  });

  it("restore round-trip", async () => {
    const { token } = await seedAuthed();
    const id = await createContact(token, "Round trip");
    await request(app)
      .delete(`/contacts/${id}`)
      .set("Authorization", `Bearer ${token}`);

    const restored = await request(app)
      .post(`/contacts/${id}/restore`)
      .set("Authorization", `Bearer ${token}`);
    expect(restored.status).toBe(200);
    expect(restored.body.data.deletedAt).toBeNull();

    const list = await request(app)
      .get("/contacts")
      .set("Authorization", `Bearer ${token}`);
    expect(
      (list.body.data as Array<{ id: string }>).find((r) => r.id === id),
    ).toBeDefined();
  });
});
