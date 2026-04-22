import { describe, it, expect } from "vitest";
import request from "supertest";
import { createApp } from "../../../app.js";
import { rawPrisma } from "../../../shared/db-escape.js";
import { createWithOwner } from "../../tenants/repo.js";
import { signAccess } from "../../../shared/jwt.js";

const app = createApp();

async function seedOwner(orgName = "Acme"): Promise<{
  tenantId: string;
  userId: string;
  token: string;
}> {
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

function csv(rows: string[][]): Buffer {
  return Buffer.from(rows.map((r) => r.join(",")).join("\n"), "utf8");
}

const HEADER = [
  "name",
  "email",
  "phone",
  "company",
  "source",
  "status",
  "assignee_email",
  "notes",
];

describe("POST /leads/import — happy path", () => {
  it("inserts every valid row and reports 0 errors", async () => {
    const { tenantId, token } = await seedOwner();
    const file = csv([
      HEADER,
      ["Rahul Kumar", "rahul@example.com", "+91 90000 11111", "Acme", "Website", "NEW", "", "Hot lead"],
      ["Priya Sharma", "priya@example.com", "", "Init", "Referral", "CONTACTED", "", ""],
      ["Asha Iyer", "", "+91 99999 88888", "", "", "", "", ""],
    ]);

    const res = await request(app)
      .post("/leads/import")
      .set("Authorization", `Bearer ${token}`)
      .attach("file", file, { filename: "leads.csv", contentType: "text/csv" });

    expect(res.status).toBe(200);
    expect(res.body.data).toEqual({ totalRows: 3, inserted: 3, errors: [] });

    const all = await rawPrisma().lead.findMany({ where: { tenantId } });
    expect(all).toHaveLength(3);
    const names = all.map((l) => l.name).sort();
    expect(names).toEqual(["Asha Iyer", "Priya Sharma", "Rahul Kumar"]);
    // Defaulted status applied for the row that left it blank.
    const asha = all.find((l) => l.name === "Asha Iyer")!;
    expect(asha.status).toBe("NEW");
  });
});

describe("POST /leads/import — mixed CSV", () => {
  it("inserts the valid rows and lists per-row errors with the right row #", async () => {
    const { tenantId, token } = await seedOwner();
    const file = csv([
      HEADER,
      ["Good One", "good@example.com", "", "", "", "NEW", "", ""],
      ["", "noname@example.com", "", "", "", "", "", ""], // row 3: missing name
      ["Bad Email", "not-an-email", "", "", "", "", "", ""], // row 4: bad email
      ["Bad Status", "ok@example.com", "", "", "", "BOGUS", "", ""], // row 5: bad status
      ["Good Two", "good2@example.com", "", "", "", "QUALIFIED", "", ""],
    ]);

    const res = await request(app)
      .post("/leads/import")
      .set("Authorization", `Bearer ${token}`)
      .attach("file", file, { filename: "leads.csv", contentType: "text/csv" });

    expect(res.status).toBe(200);
    expect(res.body.data.totalRows).toBe(5);
    expect(res.body.data.inserted).toBe(2);
    expect(res.body.data.errors).toHaveLength(3);

    const errs = res.body.data.errors as Array<{ row: number; field: string }>;
    expect(errs.find((e) => e.row === 3 && e.field === "name")).toBeTruthy();
    expect(errs.find((e) => e.row === 4 && e.field === "email")).toBeTruthy();
    expect(errs.find((e) => e.row === 5 && e.field === "status")).toBeTruthy();

    const all = await rawPrisma().lead.findMany({ where: { tenantId } });
    expect(all).toHaveLength(2);
  });
});

describe("POST /leads/import — guards", () => {
  it("> 1000 data rows → 422 CSV_TOO_MANY_ROWS, no inserts", async () => {
    const { tenantId, token } = await seedOwner();
    const rows: string[][] = [HEADER];
    for (let i = 0; i < 1001; i++) {
      rows.push([`Lead ${i}`, "", "", "", "", "", "", ""]);
    }
    const res = await request(app)
      .post("/leads/import")
      .set("Authorization", `Bearer ${token}`)
      .attach("file", csv(rows), { filename: "big.csv", contentType: "text/csv" });

    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe("CSV_TOO_MANY_ROWS");
    expect(res.body.error.meta).toMatchObject({ rowCount: 1001, max: 1000 });

    const count = await rawPrisma().lead.count({ where: { tenantId } });
    expect(count).toBe(0);
  });

  it("> 1 MB upload → 422 CSV_TOO_LARGE", async () => {
    const { token } = await seedOwner();
    const big = Buffer.alloc(1.2 * 1024 * 1024, 65); // 'A' bytes — multer rejects on size before parse
    const res = await request(app)
      .post("/leads/import")
      .set("Authorization", `Bearer ${token}`)
      .attach("file", big, { filename: "huge.csv", contentType: "text/csv" });

    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe("CSV_TOO_LARGE");
  });

  it("non-csv mime → 422 CSV_BAD_MIME", async () => {
    const { token } = await seedOwner();
    const res = await request(app)
      .post("/leads/import")
      .set("Authorization", `Bearer ${token}`)
      .attach("file", Buffer.from("name\nx"), {
        filename: "leads.png",
        contentType: "image/png",
      });

    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe("CSV_BAD_MIME");
  });

  it("missing file → 422 CSV_MISSING", async () => {
    const { token } = await seedOwner();
    const res = await request(app)
      .post("/leads/import")
      .set("Authorization", `Bearer ${token}`);
    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe("CSV_MISSING");
  });
});

describe("POST /leads/import — assignee resolution", () => {
  it("assignee_email of a tenant member → assigneeId stamped on the lead", async () => {
    const { tenantId, token } = await seedOwner();
    const member = await rawPrisma().user.create({
      data: {
        tenantId,
        email: "teammate@example.com",
        passwordHash: "x",
        role: "MEMBER",
        isVerified: true,
      },
    });
    const file = csv([
      HEADER,
      ["Lead Mine", "lead@example.com", "", "", "", "NEW", "teammate@example.com", ""],
    ]);
    const res = await request(app)
      .post("/leads/import")
      .set("Authorization", `Bearer ${token}`)
      .attach("file", file, { filename: "leads.csv", contentType: "text/csv" });
    expect(res.status).toBe(200);
    expect(res.body.data.inserted).toBe(1);

    const row = await rawPrisma().lead.findFirst({ where: { tenantId } });
    expect(row?.assigneeId).toBe(member.id);
  });

  it("assignee_email from another tenant → row error, no insert", async () => {
    const a = await seedOwner("Alpha");
    const b = await seedOwner("Bravo");
    const file = csv([
      HEADER,
      ["Cross Tenant", "x@example.com", "", "", "", "NEW", "bravo-owner@example.com", ""],
    ]);
    const res = await request(app)
      .post("/leads/import")
      .set("Authorization", `Bearer ${a.token}`)
      .attach("file", file, { filename: "leads.csv", contentType: "text/csv" });
    expect(res.status).toBe(200);
    expect(res.body.data.inserted).toBe(0);
    expect(res.body.data.errors[0]).toMatchObject({
      row: 2,
      field: "assignee_email",
    });

    const inA = await rawPrisma().lead.count({ where: { tenantId: a.tenantId } });
    const inB = await rawPrisma().lead.count({ where: { tenantId: b.tenantId } });
    expect(inA).toBe(0);
    expect(inB).toBe(0);
  });
});

describe("POST /leads/import — tenant isolation", () => {
  it("imported leads always carry the caller's tenantId", async () => {
    const a = await seedOwner("Alpha");
    const b = await seedOwner("Bravo");
    const file = csv([
      HEADER,
      ["A's Lead", "a@example.com", "", "", "", "NEW", "", ""],
    ]);
    await request(app)
      .post("/leads/import")
      .set("Authorization", `Bearer ${a.token}`)
      .attach("file", file, { filename: "leads.csv", contentType: "text/csv" });
    const inA = await rawPrisma().lead.count({ where: { tenantId: a.tenantId } });
    const inB = await rawPrisma().lead.count({ where: { tenantId: b.tenantId } });
    expect(inA).toBe(1);
    expect(inB).toBe(0);
  });
});
