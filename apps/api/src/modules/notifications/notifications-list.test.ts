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

async function seedNotification(
  tenantId: string,
  userId: string,
  opts: { title: string; readAt?: Date | null } = { title: "n" },
): Promise<string> {
  const row = await rawPrisma().notification.create({
    data: {
      tenantId,
      userId,
      type: "INVOICE_PAID",
      title: opts.title,
      readAt: opts.readAt ?? null,
    },
  });
  return row.id;
}

describe("GET /notifications", () => {
  it("returns the caller's notifications ordered by createdAt desc", async () => {
    const a = await seedOwner("Alpha");
    await seedNotification(a.tenantId, a.userId, { title: "first" });
    // Tiny delay to guarantee distinct createdAt timestamps in the same ms.
    await new Promise((r) => setTimeout(r, 10));
    await seedNotification(a.tenantId, a.userId, { title: "second" });

    const res = await request(app)
      .get("/notifications")
      .set("Authorization", `Bearer ${a.token}`);
    expect(res.status).toBe(200);
    const rows = res.body.data as Array<{ title: string }>;
    expect(rows).toHaveLength(2);
    expect(rows[0]!.title).toBe("second");
    expect(rows[1]!.title).toBe("first");
  });

  it("unreadOnly=true filters out read rows", async () => {
    const a = await seedOwner("Alpha");
    await seedNotification(a.tenantId, a.userId, {
      title: "read-already",
      readAt: new Date(),
    });
    await seedNotification(a.tenantId, a.userId, { title: "still-unread" });

    const res = await request(app)
      .get("/notifications?unreadOnly=true")
      .set("Authorization", `Bearer ${a.token}`);
    expect(res.status).toBe(200);
    const rows = res.body.data as Array<{ title: string }>;
    expect(rows).toHaveLength(1);
    expect(rows[0]!.title).toBe("still-unread");
  });

  it("never returns notifications belonging to another tenant", async () => {
    const a = await seedOwner("Alpha");
    const b = await seedOwner("Bravo");
    await seedNotification(b.tenantId, b.userId, { title: "B-only" });

    const res = await request(app)
      .get("/notifications")
      .set("Authorization", `Bearer ${a.token}`);
    expect(res.status).toBe(200);
    expect(res.body.data).toEqual([]);
  });
});
