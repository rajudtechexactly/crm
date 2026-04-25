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

describe("GET /me/notification-preferences", () => {
  it("with no row → returns each registry event with all-true defaults", async () => {
    const a = await seedOwner("Alpha");
    const res = await request(app)
      .get("/me/notification-preferences")
      .set("Authorization", `Bearer ${a.token}`);
    expect(res.status).toBe(200);
    const events = res.body.data.events as Array<{
      key: string;
      current: { email: boolean; sms: boolean; inApp: boolean };
      channels: string[];
    }>;
    const invoicePaid = events.find((e) => e.key === "INVOICE_PAID");
    expect(invoicePaid).toBeDefined();
    expect(invoicePaid!.current).toEqual({ email: true, sms: true, inApp: true });
    // Registry omits SMS for INVOICE_PAID until a SMS producer is wired.
    expect(invoicePaid!.channels).toEqual(["EMAIL", "IN_APP"]);
  });

  it("with a row that disabled email → that event's current.email === false; others stay default", async () => {
    const a = await seedOwner("Alpha");
    await rawPrisma().notificationPreference.create({
      data: {
        tenantId: a.tenantId,
        userId: a.userId,
        eventType: "INVOICE_PAID",
        emailEnabled: false,
        smsEnabled: true,
        inAppEnabled: true,
      },
    });
    const res = await request(app)
      .get("/me/notification-preferences")
      .set("Authorization", `Bearer ${a.token}`);
    expect(res.status).toBe(200);
    const invoicePaid = res.body.data.events.find(
      (e: { key: string }) => e.key === "INVOICE_PAID",
    );
    expect(invoicePaid.current).toEqual({
      email: false,
      sms: true,
      inApp: true,
    });
  });
});
