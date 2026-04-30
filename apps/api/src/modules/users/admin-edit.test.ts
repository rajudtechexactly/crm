import { describe, it, expect } from "vitest";
import request from "supertest";
import bcrypt from "bcryptjs";
import { createApp } from "../../app.js";
import { rawPrisma } from "../../shared/db-escape.js";
import { createWithOwner } from "../tenants/repo.js";
import { signAccess } from "../../shared/jwt.js";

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
) {
  const passwordHash = await bcrypt.hash("Aa1bcdefghij", 4);
  const u = await rawPrisma().user.create({
    data: {
      tenantId,
      email: `${role.toLowerCase()}-${Date.now()}-${Math.random()}@x.test`,
      passwordHash,
      role,
      isVerified: true,
      name: role,
    },
  });
  return {
    id: u.id,
    token: signAccess({ sub: u.id, tenantId, role }),
  };
}

describe("Story 15.1 — PATCH /users/:id", () => {
  it("OWNER edits MEMBER's name → 200 + DTO carries the new name", async () => {
    const owner = await seedTenant();
    const ownerToken = signAccess({
      sub: owner.userId, tenantId: owner.tenantId, role: "OWNER",
    });
    const m = await seedMember(owner.tenantId, "MEMBER");

    const res = await request(app)
      .patch(`/users/${m.id}`)
      .set("Authorization", `Bearer ${ownerToken}`)
      .send({ name: "Renamed Member" });
    expect(res.status).toBe(200);
    expect(res.body.data.name).toBe("Renamed Member");
  });

  it("ADMIN promotes MEMBER → ADMIN: 200", async () => {
    const owner = await seedTenant();
    const adminActor = await seedMember(owner.tenantId, "ADMIN");
    const m = await seedMember(owner.tenantId, "MEMBER");
    const res = await request(app)
      .patch(`/users/${m.id}`)
      .set("Authorization", `Bearer ${adminActor.token}`)
      .send({ role: "ADMIN" });
    expect(res.status).toBe(200);
    expect(res.body.data.role).toBe("ADMIN");
  });

  it("ADMIN tries MEMBER → OWNER → 403 CANNOT_INVITE_OWNER", async () => {
    const owner = await seedTenant();
    const adminActor = await seedMember(owner.tenantId, "ADMIN");
    const m = await seedMember(owner.tenantId, "MEMBER");

    const res = await request(app)
      .patch(`/users/${m.id}`)
      .set("Authorization", `Bearer ${adminActor.token}`)
      .send({ role: "OWNER" });
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe("CANNOT_INVITE_OWNER");
  });

  it("OWNER demotes ADMIN to MEMBER: 200; ADMIN demotes OWNER → 403", async () => {
    const owner = await seedTenant();
    const ownerToken = signAccess({
      sub: owner.userId, tenantId: owner.tenantId, role: "OWNER",
    });
    const admin = await seedMember(owner.tenantId, "ADMIN");
    const secondOwner = await seedMember(owner.tenantId, "OWNER");

    const ok = await request(app)
      .patch(`/users/${admin.id}`)
      .set("Authorization", `Bearer ${ownerToken}`)
      .send({ role: "MEMBER" });
    expect(ok.status).toBe(200);

    const denied = await request(app)
      .patch(`/users/${secondOwner.id}`)
      .set("Authorization", `Bearer ${admin.token}`)
      .send({ role: "MEMBER" });
    expect(denied.status).toBe(403);
    expect(denied.body.error.code).toBe("CANNOT_INVITE_OWNER");
  });

  it("self-role-edit → 422 CANNOT_EDIT_SELF_ROLE", async () => {
    const owner = await seedTenant();
    const ownerToken = signAccess({
      sub: owner.userId, tenantId: owner.tenantId, role: "OWNER",
    });
    const res = await request(app)
      .patch(`/users/${owner.userId}`)
      .set("Authorization", `Bearer ${ownerToken}`)
      .send({ role: "MEMBER" });
    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe("CANNOT_EDIT_SELF_ROLE");
  });

  it("last-OWNER demotion → 422 LAST_OWNER_PROTECTED", async () => {
    // Setup: a tenant with EXACTLY one OWNER (the seeded one). Spawn a
    // separate user to act as the API caller; mint a JWT that claims OWNER
    // role even though their DB row is MEMBER. The service trusts ctx.role
    // for the OWNER-on-OWNER gate but the live DB count drives the
    // last-OWNER guard.
    const owner = await seedTenant();
    const actor = await seedMember(owner.tenantId, "MEMBER");
    const ghostOwnerToken = signAccess({
      sub: actor.id, tenantId: owner.tenantId, role: "OWNER",
    });

    const liveOwners = await rawPrisma().user.findMany({
      where: { tenantId: owner.tenantId, role: "OWNER", deletedAt: null },
    });
    expect(liveOwners).toHaveLength(1);
    expect(liveOwners[0]!.id).toBe(owner.userId);

    const res = await request(app)
      .patch(`/users/${owner.userId}`)
      .set("Authorization", `Bearer ${ghostOwnerToken}`)
      .send({ role: "ADMIN" });
    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe("LAST_OWNER_PROTECTED");
  });
});
