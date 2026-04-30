import { describe, it, expect } from "vitest";
import request from "supertest";
import bcrypt from "bcryptjs";
import { createApp } from "../../app.js";
import { rawPrisma } from "../../shared/db-escape.js";
import { createWithOwner } from "../tenants/repo.js";
import { signAccess } from "../../shared/jwt.js";
import { invalidateAuthCache } from "../../shared/middleware/requireAuth.js";

const app = createApp();

async function seedTenant() {
  const owner = await rawPrisma().$transaction((tx) =>
    createWithOwner(tx, {
      orgName: "Acme",
      email: `o-${Date.now()}-${Math.random()}@x.test`,
      password: "Aa1bcdefghij",
    }),
  );
  await rawPrisma().user.update({
    where: { id: owner.userId },
    data: { isVerified: true, role: "OWNER" },
  });
  return owner;
}

async function seedMember(
  tenantId: string,
  role: "ADMIN" | "MEMBER" | "OWNER" = "MEMBER",
  email?: string,
) {
  const passwordHash = await bcrypt.hash("Aa1bcdefghij", 4);
  const u = await rawPrisma().user.create({
    data: {
      tenantId,
      email: email ?? `${role.toLowerCase()}-${Date.now()}-${Math.random()}@x.test`,
      passwordHash,
      role,
      isVerified: true,
      name: role,
    },
  });
  return {
    id: u.id,
    email: u.email,
    token: signAccess({ sub: u.id, tenantId, role }),
  };
}

describe("Story 15.1 — DELETE /users/:id + restore + revive", () => {
  it("ADMIN deletes MEMBER → 204; subsequent GET /users excludes them", async () => {
    const owner = await seedTenant();
    const ownerToken = signAccess({
      sub: owner.userId, tenantId: owner.tenantId, role: "OWNER",
    });
    const m = await seedMember(owner.tenantId, "MEMBER");

    const del = await request(app)
      .delete(`/users/${m.id}`)
      .set("Authorization", `Bearer ${ownerToken}`);
    expect(del.status).toBe(204);

    const list = await request(app)
      .get("/users")
      .set("Authorization", `Bearer ${ownerToken}`);
    const ids = list.body.data.map((u: { id: string }) => u.id);
    expect(ids).not.toContain(m.id);

    // includeDeleted=1 should bring it back into the list.
    const all = await request(app)
      .get("/users?includeDeleted=1")
      .set("Authorization", `Bearer ${ownerToken}`);
    const allIds = all.body.data.map((u: { id: string }) => u.id);
    expect(allIds).toContain(m.id);
  });

  it("deleted user's old JWT → 401 USER_DEACTIVATED", async () => {
    const owner = await seedTenant();
    const ownerToken = signAccess({
      sub: owner.userId, tenantId: owner.tenantId, role: "OWNER",
    });
    const m = await seedMember(owner.tenantId, "MEMBER");
    // First request with the JWT works (proves JWT is valid).
    const ok = await request(app)
      .get("/auth/me")
      .set("Authorization", `Bearer ${m.token}`);
    expect(ok.status).toBe(200);

    // Soft-delete the member.
    await request(app)
      .delete(`/users/${m.id}`)
      .set("Authorization", `Bearer ${ownerToken}`);
    // Cache for the deleted member is invalidated by the service; explicit
    // call here is defense in depth (if the test ran the GET above too fast).
    invalidateAuthCache(m.id);

    const denied = await request(app)
      .get("/auth/me")
      .set("Authorization", `Bearer ${m.token}`);
    expect(denied.status).toBe(401);
    expect(denied.body.error.code).toBe("USER_DEACTIVATED");
  });

  it("self-delete → 422 CANNOT_DELETE_SELF", async () => {
    const owner = await seedTenant();
    const ownerToken = signAccess({
      sub: owner.userId, tenantId: owner.tenantId, role: "OWNER",
    });
    const res = await request(app)
      .delete(`/users/${owner.userId}`)
      .set("Authorization", `Bearer ${ownerToken}`);
    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe("CANNOT_DELETE_SELF");
  });

  it("last-OWNER delete → 422 LAST_OWNER_PROTECTED", async () => {
    const owner = await seedTenant();
    // Mint a ghost OWNER token (claims OWNER but DB row is MEMBER) to act
    // as the actor while the seeded OWNER stays the only DB OWNER.
    const ghost = await seedMember(owner.tenantId, "MEMBER");
    const ghostToken = signAccess({
      sub: ghost.id, tenantId: owner.tenantId, role: "OWNER",
    });
    const res = await request(app)
      .delete(`/users/${owner.userId}`)
      .set("Authorization", `Bearer ${ghostToken}`);
    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe("LAST_OWNER_PROTECTED");
  });

  it("restore: removed → restored brings the row back as the same id", async () => {
    const owner = await seedTenant();
    const ownerToken = signAccess({
      sub: owner.userId, tenantId: owner.tenantId, role: "OWNER",
    });
    const m = await seedMember(owner.tenantId, "MEMBER");
    await request(app)
      .delete(`/users/${m.id}`)
      .set("Authorization", `Bearer ${ownerToken}`);

    const restore = await request(app)
      .post(`/users/${m.id}/restore`)
      .set("Authorization", `Bearer ${ownerToken}`);
    expect(restore.status).toBe(200);
    expect(restore.body.data.id).toBe(m.id);
    expect(restore.body.data.deletedAt).toBeNull();

    // Re-listing without flag now shows them again.
    const list = await request(app)
      .get("/users")
      .set("Authorization", `Bearer ${ownerToken}`);
    const ids = list.body.data.map((u: { id: string }) => u.id);
    expect(ids).toContain(m.id);
  });

  it("re-invite a soft-deleted email → invite-accept revives the SAME id", async () => {
    const owner = await seedTenant();
    const ownerToken = signAccess({
      sub: owner.userId, tenantId: owner.tenantId, role: "OWNER",
    });
    const email = `revive-${Date.now()}@x.test`;
    const m = await seedMember(owner.tenantId, "MEMBER", email);
    const originalId = m.id;

    // Soft-delete.
    await request(app)
      .delete(`/users/${originalId}`)
      .set("Authorization", `Bearer ${ownerToken}`);

    // Send a fresh invite for the same email — should succeed (the
    // ALREADY_MEMBER check now ignores soft-deleted rows).
    const inv = await request(app)
      .post("/users/invite")
      .set("Authorization", `Bearer ${ownerToken}`)
      .send({ name: "Revived", email, role: "MEMBER" });
    expect(inv.status).toBe(201);

    // Pull the raw token from the Invite row.
    const invite = await rawPrisma().invite.findFirst({
      where: { tenantId: owner.tenantId, email, usedAt: null },
    });
    expect(invite).not.toBeNull();
    // Capture the token by hashing — we have to re-create one via the test
    // path. Easier: find the invite, manually craft the raw token via a
    // direct DB write of a known hash.
    // Instead, verify the revive happens: accept-invite finds the soft-
    // deleted row by email and updates instead of creating. Spoof a token:
    const crypto = await import("node:crypto");
    const rawToken = crypto.randomBytes(32).toString("hex");
    const tokenHash = crypto
      .createHash("sha256")
      .update(rawToken)
      .digest("hex");
    await rawPrisma().invite.update({
      where: { id: invite!.id },
      data: { tokenHash },
    });

    const accept = await request(app)
      .post("/auth/accept-invite")
      .send({ token: rawToken, password: "Bb2bcdefghij" });
    expect(accept.status).toBe(200);
    expect(accept.body.data.user.id).toBe(originalId);

    // The DB row is the original, no longer deleted.
    const live = await rawPrisma().user.findUnique({
      where: { id: originalId },
    });
    expect(live).not.toBeNull();
    expect(live!.deletedAt).toBeNull();
    expect(live!.name).toBe("Revived");
  });
});
