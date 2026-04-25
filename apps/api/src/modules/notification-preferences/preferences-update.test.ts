import { describe, it, expect } from "vitest";
import request from "supertest";
import { createApp } from "../../app.js";
import { rawPrisma } from "../../shared/db-escape.js";
import { createWithOwner } from "../tenants/repo.js";
import { signAccess } from "../../shared/jwt.js";

const app = createApp();

async function seedOwner(orgName: string) {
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

describe("PATCH /me/notification-preferences/:eventType", () => {
  it("creates the row on first PATCH, then partial PATCH updates only supplied fields", async () => {
    const a = await seedOwner("Alpha");

    const r1 = await request(app)
      .patch("/me/notification-preferences/INVOICE_PAID")
      .set("Authorization", `Bearer ${a.token}`)
      .send({ email: false });
    expect(r1.status).toBe(200);
    expect(r1.body.data.current).toEqual({
      email: false,
      sms: true,
      inApp: true,
    });

    // Partial PATCH — only inApp supplied; email stays false.
    const r2 = await request(app)
      .patch("/me/notification-preferences/INVOICE_PAID")
      .set("Authorization", `Bearer ${a.token}`)
      .send({ inApp: false });
    expect(r2.status).toBe(200);
    expect(r2.body.data.current).toEqual({
      email: false,
      sms: true,
      inApp: false,
    });

    // Verify the row in DB.
    const row = await rawPrisma().notificationPreference.findFirst({
      where: { userId: a.userId, eventType: "INVOICE_PAID" },
    });
    expect(row).not.toBeNull();
    expect(row!.emailEnabled).toBe(false);
    expect(row!.inAppEnabled).toBe(false);
  });

  it("unknown eventType → 400 VALIDATION_ERROR (registry membership check)", async () => {
    const a = await seedOwner("Alpha");
    const res = await request(app)
      .patch("/me/notification-preferences/SOMETHING_FAKE")
      .set("Authorization", `Bearer ${a.token}`)
      .send({ email: false });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("VALIDATION_ERROR");
  });

  it("empty body (no email/sms/inApp) → 400", async () => {
    const a = await seedOwner("Alpha");
    const res = await request(app)
      .patch("/me/notification-preferences/INVOICE_PAID")
      .set("Authorization", `Bearer ${a.token}`)
      .send({});
    expect(res.status).toBe(400);
  });
});
