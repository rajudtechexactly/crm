import { describe, it, expect } from "vitest";
import request from "supertest";
import { createApp } from "../../app.js";
import { rawPrisma } from "../../shared/db-escape.js";
import { createWithOwner } from "../tenants/repo.js";

const app = createApp();

const creds = {
  orgName: "Acme",
  email: "owner@acme.test",
  password: "Aa1bcdefghij",
};

async function seedVerifiedTenant(): Promise<{ tenantId: string }> {
  const t = await rawPrisma().$transaction((tx) => createWithOwner(tx, creds));
  await rawPrisma().user.update({
    where: { id: t.userId },
    data: { isVerified: true },
  });
  return { tenantId: t.tenantId };
}

describe("POST /auth/login — suspended-tenant gate", () => {
  it("suspended tenant → 403 ACCOUNT_SUSPENDED", async () => {
    const { tenantId } = await seedVerifiedTenant();
    await rawPrisma().tenant.update({
      where: { id: tenantId },
      data: { suspendedAt: new Date() },
    });

    const res = await request(app)
      .post("/auth/login")
      .send({ email: creds.email, password: creds.password });
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe("ACCOUNT_SUSPENDED");
  });

  it("reactivated tenant → login succeeds", async () => {
    const { tenantId } = await seedVerifiedTenant();
    await rawPrisma().tenant.update({
      where: { id: tenantId },
      data: { suspendedAt: new Date() },
    });
    // Reactivate.
    await rawPrisma().tenant.update({
      where: { id: tenantId },
      data: { suspendedAt: null },
    });

    const res = await request(app)
      .post("/auth/login")
      .send({ email: creds.email, password: creds.password });
    expect(res.status).toBe(200);
    expect(res.body.data.accessToken).toEqual(expect.any(String));
  });

  it("active tenant → login still works (no regression)", async () => {
    await seedVerifiedTenant();
    const res = await request(app)
      .post("/auth/login")
      .send({ email: creds.email, password: creds.password });
    expect(res.status).toBe(200);
  });
});
