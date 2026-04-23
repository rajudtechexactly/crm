import { describe, it, expect } from "vitest";
import request from "supertest";
import { createApp } from "../../app.js";
import { rawPrisma } from "../../shared/db-escape.js";
import { createWithOwner } from "../tenants/repo.js";
import { signAccess } from "../../shared/jwt.js";

const app = createApp();

async function seedOwner(): Promise<{ tenantId: string; userId: string; token: string }> {
  const db = rawPrisma();
  const created = await db.$transaction((tx) =>
    createWithOwner(tx, {
      orgName: "Acme",
      email: "owner@example.com",
      password: "Aa1bcdefghij",
    }),
  );
  await db.user.update({
    where: { id: created.userId },
    data: { isVerified: true, role: "OWNER" },
  });
  const token = signAccess({
    sub: created.userId,
    tenantId: created.tenantId,
    role: "OWNER",
  });
  return { tenantId: created.tenantId, userId: created.userId, token };
}

describe("POST /leads/:id/convert", () => {
  it("creates a contact, links it back, and flips lead status to QUALIFIED", async () => {
    const { tenantId, userId, token } = await seedOwner();

    const lead = await rawPrisma().lead.create({
      data: {
        tenantId,
        name: "Rahul Kumar",
        email: "rahul@example.com",
        phone: "+91 90000 11111",
        company: "Acme Pvt Ltd",
        createdByUserId: userId,
      },
    });

    const res = await request(app)
      .post(`/leads/${lead.id}/convert`)
      .set("Authorization", `Bearer ${token}`);

    expect(res.status).toBe(200);
    expect(res.body.data.contact).toMatchObject({
      name: "Rahul Kumar",
      email: "rahul@example.com",
      phone: "+91 90000 11111",
      company: "Acme Pvt Ltd",
    });
    expect(res.body.data.lead.status).toBe("QUALIFIED");
    expect(res.body.data.lead.convertedContactId).toBe(res.body.data.contact.id);

    const dbLead = await rawPrisma().lead.findUnique({ where: { id: lead.id } });
    expect(dbLead?.convertedContactId).toBe(res.body.data.contact.id);
    expect(dbLead?.status).toBe("QUALIFIED");

    const dbContact = await rawPrisma().contact.findUnique({
      where: { id: res.body.data.contact.id },
    });
    expect(dbContact?.tenantId).toBe(tenantId);
    expect(dbContact?.leadId).toBe(lead.id);
  });

  it("second convert call returns 409 LEAD_ALREADY_CONVERTED", async () => {
    const { tenantId, userId, token } = await seedOwner();
    const lead = await rawPrisma().lead.create({
      data: { tenantId, name: "Once Only", createdByUserId: userId },
    });
    const first = await request(app)
      .post(`/leads/${lead.id}/convert`)
      .set("Authorization", `Bearer ${token}`);
    expect(first.status).toBe(200);

    const second = await request(app)
      .post(`/leads/${lead.id}/convert`)
      .set("Authorization", `Bearer ${token}`);
    expect(second.status).toBe(409);
    expect(second.body.error.code).toBe("LEAD_ALREADY_CONVERTED");
    expect(second.body.error.meta.contactId).toBe(first.body.data.contact.id);
  });

  it("conversion ignores the duplicate-email check (intentional)", async () => {
    const { tenantId, userId, token } = await seedOwner();
    // Pre-existing contact with the same email — would normally trigger 409 on POST /contacts.
    await rawPrisma().contact.create({
      data: {
        tenantId,
        name: "Existing Contact",
        email: "shared@example.com",
        createdByUserId: userId,
      },
    });
    const lead = await rawPrisma().lead.create({
      data: {
        tenantId,
        name: "Lead Same Email",
        email: "shared@example.com",
        createdByUserId: userId,
      },
    });

    const res = await request(app)
      .post(`/leads/${lead.id}/convert`)
      .set("Authorization", `Bearer ${token}`);
    expect(res.status).toBe(200);
    expect(res.body.data.contact.email).toBe("shared@example.com");
  });

  it("404 on cross-tenant lead id", async () => {
    const a = await seedOwner();
    // Build a second tenant with its own lead
    const dbB = rawPrisma();
    const b = await dbB.$transaction((tx) =>
      createWithOwner(tx, {
        orgName: "Bravo",
        email: "owner-b@example.com",
        password: "Aa1bcdefghij",
      }),
    );
    const bsLead = await dbB.lead.create({
      data: { tenantId: b.tenantId, name: "B's Lead", createdByUserId: b.userId },
    });
    const res = await request(app)
      .post(`/leads/${bsLead.id}/convert`)
      .set("Authorization", `Bearer ${a.token}`);
    expect(res.status).toBe(404);
  });
});
