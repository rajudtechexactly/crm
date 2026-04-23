import { describe, it, expect } from "vitest";
import crypto from "node:crypto";
import bcrypt from "bcryptjs";
import request from "supertest";
import { createApp } from "../../app.js";
// Test seeding + state inspection is cross-tenant — use the raw client.
import { rawPrisma } from "../../shared/db-escape.js";
import { createWithOwner, sha256 } from "../tenants/repo.js";
import type { Role } from "@crm/shared-types";

const app = createApp();

const owner = {
  orgName: "Acme Co",
  email: "owner@example.com",
  password: "Aa1bcdefghij",
};

async function seedInvite(opts?: {
  role?: Role;
  email?: string;
  name?: string | null;
  expiresAt?: Date;
  usedAt?: Date;
  raw?: string;
}): Promise<{
  tenantId: string;
  inviteId: string;
  raw: string;
  email: string;
  name: string | null;
}> {
  const db = rawPrisma();
  const { userId, tenantId } = await db.$transaction((tx) =>
    createWithOwner(tx, owner),
  );
  await db.user.update({ where: { id: userId }, data: { isVerified: true } });

  const raw = opts?.raw ?? crypto.randomBytes(32).toString("hex");
  const email = opts?.email ?? "teammate@example.com";
  const name = opts?.name ?? "Team Mate";
  const created = await db.invite.create({
    data: {
      tenantId,
      email,
      name,
      role: (opts?.role ?? "MEMBER") as Role,
      tokenHash: sha256(raw),
      invitedByUserId: userId,
      expiresAt: opts?.expiresAt ?? new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
      usedAt: opts?.usedAt ?? null,
    },
  });
  return { tenantId, inviteId: created.id, raw, email, name };
}

describe("GET /auth/invite-info", () => {
  it("returns tenant + role + email + inviter for a valid token", async () => {
    const { raw, email, name } = await seedInvite({ role: "ADMIN" });
    const res = await request(app).get("/auth/invite-info").query({ token: raw });
    expect(res.status).toBe(200);
    expect(res.body.data).toEqual({
      email,
      name,
      role: "ADMIN",
      tenantName: owner.orgName,
      invitedBy: owner.email,
    });
  });

  it("410 on expired token", async () => {
    const { raw } = await seedInvite({ expiresAt: new Date(Date.now() - 60_000) });
    const res = await request(app).get("/auth/invite-info").query({ token: raw });
    expect(res.status).toBe(410);
    expect(res.body.error.code).toBe("TOKEN_EXPIRED");
  });
});

describe("POST /auth/accept-invite", () => {
  it("valid token creates user in existing tenant with invited role, no new tenant", async () => {
    const { tenantId, raw, email, name } = await seedInvite({ role: "ADMIN" });
    const password = "JoinPass1abcdef";

    const tenantsBefore = await rawPrisma().tenant.count();

    const res = await request(app)
      .post("/auth/accept-invite")
      .send({ token: raw, password });

    expect(res.status).toBe(200);
    expect(res.body.data.accessToken).toEqual(expect.any(String));
    expect(res.body.data.user).toEqual({
      id: expect.any(String),
      email,
      name,
      role: "ADMIN",
      tenantId,
    });

    const tenantsAfter = await rawPrisma().tenant.count();
    expect(tenantsAfter).toBe(tenantsBefore);

    const createdUser = await rawPrisma().user.findFirst({ where: { email } });
    expect(createdUser).not.toBeNull();
    expect(createdUser!.tenantId).toBe(tenantId);
    expect(createdUser!.role).toBe("ADMIN");
    expect(createdUser!.isVerified).toBe(true);
    expect(await bcrypt.compare(password, createdUser!.passwordHash)).toBe(true);

    const invites = await rawPrisma().invite.findMany();
    expect(invites[0]!.usedAt).not.toBeNull();
  });

  it("revokes sibling open invites for same email+tenant on accept", async () => {
    const { tenantId, raw, email } = await seedInvite({ role: "ADMIN" });
    // Add a sibling open invite to same email+tenant.
    const sibling = crypto.randomBytes(32).toString("hex");
    const db = rawPrisma();
    const inviter = await db.user.findFirst({ where: { email: owner.email } });
    await db.invite.create({
      data: {
        tenantId,
        email,
        role: "MEMBER",
        tokenHash: sha256(sibling),
        invitedByUserId: inviter!.id,
        expiresAt: new Date(Date.now() + 60 * 60 * 1000),
      },
    });

    const res = await request(app)
      .post("/auth/accept-invite")
      .send({ token: raw, password: "JoinPass1abcdef" });
    expect(res.status).toBe(200);

    const invites = await db.invite.findMany();
    expect(invites).toHaveLength(2);
    for (const inv of invites) expect(inv.usedAt).not.toBeNull();
  });

  it("expired token returns 410 TOKEN_EXPIRED", async () => {
    const { raw } = await seedInvite({ expiresAt: new Date(Date.now() - 60_000) });
    const res = await request(app)
      .post("/auth/accept-invite")
      .send({ token: raw, password: "JoinPass1abcdef" });
    expect(res.status).toBe(410);
    expect(res.body.error.code).toBe("TOKEN_EXPIRED");
  });

  it("used token returns 410 TOKEN_ALREADY_USED", async () => {
    const { raw } = await seedInvite({ usedAt: new Date() });
    const res = await request(app)
      .post("/auth/accept-invite")
      .send({ token: raw, password: "JoinPass1abcdef" });
    expect(res.status).toBe(410);
    expect(res.body.error.code).toBe("TOKEN_ALREADY_USED");
  });

  it("unknown token returns 410 TOKEN_INVALID", async () => {
    await seedInvite();
    const res = await request(app)
      .post("/auth/accept-invite")
      .send({ token: "deadbeef".repeat(8), password: "JoinPass1abcdef" });
    expect(res.status).toBe(410);
    expect(res.body.error.code).toBe("TOKEN_INVALID");
  });

  it("rejects weak password", async () => {
    const { raw } = await seedInvite();
    const res = await request(app)
      .post("/auth/accept-invite")
      .send({ token: raw, password: "short" });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("VALIDATION_ERROR");
  });
});
