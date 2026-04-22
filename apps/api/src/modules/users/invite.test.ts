import { describe, it, expect } from "vitest";
import request from "supertest";
import { createApp } from "../../app.js";
// State inspection uses the raw client — tests read rows across tenant contexts.
import { rawPrisma } from "../../shared/db-escape.js";
import { createWithOwner } from "../tenants/repo.js";
import { signAccess } from "../../shared/jwt.js";
import { drainEmailOutbox, memoryTransport } from "../../test/setup.js";
import type { Role } from "@crm/shared-types";

const app = createApp();

const seed = {
  orgName: "Acme Co",
  email: "owner@example.com",
  password: "Aa1bcdefghij",
};

async function seedInviter(role: Role = "OWNER"): Promise<{
  userId: string;
  tenantId: string;
  token: string;
}> {
  const db = rawPrisma();
  const created = await db.$transaction((tx) => createWithOwner(tx, seed));
  await db.user.update({
    where: { id: created.userId },
    data: { isVerified: true, role },
  });
  const token = signAccess({
    sub: created.userId,
    tenantId: created.tenantId,
    role,
  });
  return { userId: created.userId, tenantId: created.tenantId, token };
}

describe("POST /users/invite", () => {
  it("OWNER can invite ADMIN — stores token row + emails invitee", async () => {
    const { tenantId, token } = await seedInviter("OWNER");

    const res = await request(app)
      .post("/users/invite")
      .set("Authorization", `Bearer ${token}`)
      .send({ name: "Team Mate", email: "teammate@example.com", role: "ADMIN" });

    expect(res.status).toBe(201);
    expect(res.body.data.inviteId).toEqual(expect.any(String));

    const invites = await rawPrisma().invite.findMany();
    expect(invites).toHaveLength(1);
    expect(invites[0]!.tenantId).toBe(tenantId);
    expect(invites[0]!.role).toBe("ADMIN");
    expect(invites[0]!.email).toBe("teammate@example.com");
    expect(invites[0]!.usedAt).toBeNull();

    await drainEmailOutbox();
    expect(memoryTransport.sent).toHaveLength(1);
    expect(memoryTransport.sent[0]!.template).toBe("invite");
    expect(memoryTransport.sent[0]!.to).toBe("teammate@example.com");
  });

  it("OWNER can invite MEMBER", async () => {
    const { token } = await seedInviter("OWNER");
    const res = await request(app)
      .post("/users/invite")
      .set("Authorization", `Bearer ${token}`)
      .send({ name: "Newbie", email: "newbie@example.com", role: "MEMBER" });
    expect(res.status).toBe(201);
  });

  it("ADMIN can invite MEMBER", async () => {
    const { token } = await seedInviter("ADMIN");
    const res = await request(app)
      .post("/users/invite")
      .set("Authorization", `Bearer ${token}`)
      .send({ name: "Newbie", email: "newbie@example.com", role: "MEMBER" });
    expect(res.status).toBe(201);
  });

  it("ADMIN cannot invite OWNER — 403 CANNOT_INVITE_OWNER", async () => {
    const { token } = await seedInviter("ADMIN");
    const res = await request(app)
      .post("/users/invite")
      .set("Authorization", `Bearer ${token}`)
      .send({ name: "Peer", email: "peer@example.com", role: "OWNER" });
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe("CANNOT_INVITE_OWNER");
  });

  it("MEMBER cannot invite at all — 403 FORBIDDEN from requireRole", async () => {
    const { token } = await seedInviter("MEMBER");
    const res = await request(app)
      .post("/users/invite")
      .set("Authorization", `Bearer ${token}`)
      .send({ name: "Any User", email: "any@example.com", role: "MEMBER" });
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe("FORBIDDEN");
  });

  it("rejects when the email is already a member of the tenant — 409 ALREADY_MEMBER", async () => {
    const { token } = await seedInviter("OWNER");
    const res = await request(app)
      .post("/users/invite")
      .set("Authorization", `Bearer ${token}`)
      .send({ name: "Owner Dup", email: seed.email, role: "ADMIN" });
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe("ALREADY_MEMBER");
  });

  it("401 without a bearer token", async () => {
    const res = await request(app)
      .post("/users/invite")
      .send({ name: "Any User", email: "any@example.com", role: "MEMBER" });
    expect(res.status).toBe(401);
  });

  it("400 VALIDATION_ERROR on invalid role", async () => {
    const { token } = await seedInviter("OWNER");
    const res = await request(app)
      .post("/users/invite")
      .set("Authorization", `Bearer ${token}`)
      .send({ name: "Bad Role", email: "teammate@example.com", role: "SUPER" });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("VALIDATION_ERROR");
  });
});
