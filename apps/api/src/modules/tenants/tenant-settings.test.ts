import { describe, it, expect, beforeEach } from "vitest";
import request from "supertest";
import fs from "node:fs";
import path from "node:path";
import { createApp } from "../../app.js";
// Cross-tenant cleanup + post-condition reads — rawPrisma() bypasses scoping.
import { rawPrisma } from "../../shared/db-escape.js";
import { createWithOwner } from "./repo.js";
import { signAccess } from "../../shared/jwt.js";
import { config } from "../../shared/config.js";
import type { Role } from "@crm/shared-types";

const app = createApp();

// 1×1 transparent PNG — smallest valid PNG, used to exercise the success path.
const tinyPng = Buffer.from(
  "89504E470D0A1A0A0000000D49484452000000010000000108060000001F15C4890000000D49444154789C6300010000000500010D0A2DB40000000049454E44AE426082",
  "hex",
);

async function seedAuthed(
  role: Role = "OWNER",
  orgName = "Acme",
): Promise<{ tenantId: string; userId: string; token: string }> {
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
    data: { isVerified: true, role },
  });
  const token = signAccess({
    sub: created.userId,
    tenantId: created.tenantId,
    role,
  });
  return { tenantId: created.tenantId, userId: created.userId, token };
}

beforeEach(() => {
  // Clean any stray logos from previous runs to keep on-disk assertions deterministic.
  const dir = path.resolve(config.uploadsDir);
  if (!fs.existsSync(dir)) return;
  for (const f of fs.readdirSync(dir)) {
    if (/-logo\.(png|jpg|webp)$/.test(f)) {
      fs.unlinkSync(path.join(dir, f));
    }
  }
});

describe("GET /tenants", () => {
  it("returns the caller's own settings", async () => {
    const { tenantId, token } = await seedAuthed("OWNER");
    const res = await request(app)
      .get("/tenants")
      .set("Authorization", `Bearer ${token}`);
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({
      id: tenantId,
      name: "Acme",
      gstin: null,
      address: null,
      logoUrl: null,
    });
  });

  it("MEMBER can also read (used by invoice/email rendering)", async () => {
    const { token } = await seedAuthed("MEMBER");
    const res = await request(app)
      .get("/tenants")
      .set("Authorization", `Bearer ${token}`);
    expect(res.status).toBe(200);
  });

  it("401 without bearer", async () => {
    const res = await request(app).get("/tenants");
    expect(res.status).toBe(401);
  });
});

describe("PATCH /tenants", () => {
  it("OWNER updates name + valid GSTIN + address", async () => {
    const { tenantId, token } = await seedAuthed("OWNER");
    const res = await request(app)
      .patch("/tenants")
      .set("Authorization", `Bearer ${token}`)
      .send({
        name: "Acme Pvt Ltd",
        gstin: "27ABCDE1234F1Z5",
        address: "Pune, MH",
      });
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({
      name: "Acme Pvt Ltd",
      gstin: "27ABCDE1234F1Z5",
      address: "Pune, MH",
    });
    const row = await rawPrisma().tenant.findUnique({ where: { id: tenantId } });
    expect(row?.gstin).toBe("27ABCDE1234F1Z5");
  });

  it("uppercases lowercased GSTIN before validating", async () => {
    const { token } = await seedAuthed("OWNER");
    const res = await request(app)
      .patch("/tenants")
      .set("Authorization", `Bearer ${token}`)
      .send({ name: "Acme", gstin: "27abcde1234f1z5" });
    expect(res.status).toBe(200);
    expect(res.body.data.gstin).toBe("27ABCDE1234F1Z5");
  });

  it("400 VALIDATION_ERROR on malformed GSTIN", async () => {
    const { token } = await seedAuthed("OWNER");
    const res = await request(app)
      .patch("/tenants")
      .set("Authorization", `Bearer ${token}`)
      .send({ name: "Acme", gstin: "BAD-GSTIN-123" });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("VALIDATION_ERROR");
    expect(res.body.error.details?.[0]?.field).toBe("gstin");
  });

  it("clears GSTIN when empty string is sent", async () => {
    const { token } = await seedAuthed("OWNER");
    await request(app)
      .patch("/tenants")
      .set("Authorization", `Bearer ${token}`)
      .send({ name: "Acme", gstin: "27ABCDE1234F1Z5" });
    const res = await request(app)
      .patch("/tenants")
      .set("Authorization", `Bearer ${token}`)
      .send({ name: "Acme", gstin: "" });
    expect(res.status).toBe(200);
    expect(res.body.data.gstin).toBeNull();
  });

  it("400 VALIDATION_ERROR when name is too short", async () => {
    const { token } = await seedAuthed("OWNER");
    const res = await request(app)
      .patch("/tenants")
      .set("Authorization", `Bearer ${token}`)
      .send({ name: "Ab" });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("VALIDATION_ERROR");
  });

  it("403 for ADMIN — only OWNER can edit settings", async () => {
    const { token } = await seedAuthed("ADMIN");
    const res = await request(app)
      .patch("/tenants")
      .set("Authorization", `Bearer ${token}`)
      .send({ name: "Hacked Co" });
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe("FORBIDDEN");
  });
});

describe("POST /tenants/logo", () => {
  it("OWNER uploads a small PNG → 200, file written, logoUrl set", async () => {
    const { tenantId, token } = await seedAuthed("OWNER");
    const res = await request(app)
      .post("/tenants/logo")
      .set("Authorization", `Bearer ${token}`)
      .attach("logo", tinyPng, { filename: "brand.png", contentType: "image/png" });

    expect(res.status).toBe(200);
    expect(res.body.data.logoUrl).toBe(
      `${config.uploadsPublicBase}/${tenantId}-logo.png`,
    );
    const onDisk = path.join(
      path.resolve(config.uploadsDir),
      `${tenantId}-logo.png`,
    );
    expect(fs.existsSync(onDisk)).toBe(true);
  });

  it("rejects > 2 MB file with 422 LOGO_TOO_LARGE", async () => {
    const { token } = await seedAuthed("OWNER");
    const big = Buffer.alloc(2 * 1024 * 1024 + 100, 1);
    const res = await request(app)
      .post("/tenants/logo")
      .set("Authorization", `Bearer ${token}`)
      .attach("logo", big, { filename: "big.png", contentType: "image/png" });
    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe("LOGO_TOO_LARGE");
  });

  it("rejects non-image MIME with 422 LOGO_BAD_MIME", async () => {
    const { token } = await seedAuthed("OWNER");
    const res = await request(app)
      .post("/tenants/logo")
      .set("Authorization", `Bearer ${token}`)
      .attach("logo", Buffer.from("just text"), {
        filename: "x.txt",
        contentType: "text/plain",
      });
    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe("LOGO_BAD_MIME");
  });

  it("422 LOGO_MISSING when no file is attached", async () => {
    const { token } = await seedAuthed("OWNER");
    const res = await request(app)
      .post("/tenants/logo")
      .set("Authorization", `Bearer ${token}`);
    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe("LOGO_MISSING");
  });

  it("403 for ADMIN", async () => {
    const { token } = await seedAuthed("ADMIN");
    const res = await request(app)
      .post("/tenants/logo")
      .set("Authorization", `Bearer ${token}`)
      .attach("logo", tinyPng, { filename: "brand.png", contentType: "image/png" });
    expect(res.status).toBe(403);
  });
});

describe("DELETE /tenants/logo", () => {
  it("clears logoUrl and removes the file from disk", async () => {
    const { tenantId, token } = await seedAuthed("OWNER");
    await request(app)
      .post("/tenants/logo")
      .set("Authorization", `Bearer ${token}`)
      .attach("logo", tinyPng, { filename: "brand.png", contentType: "image/png" });

    const res = await request(app)
      .delete("/tenants/logo")
      .set("Authorization", `Bearer ${token}`);

    expect(res.status).toBe(200);
    expect(res.body.data.logoUrl).toBeNull();
    const onDisk = path.join(
      path.resolve(config.uploadsDir),
      `${tenantId}-logo.png`,
    );
    expect(fs.existsSync(onDisk)).toBe(false);
  });

  it("403 for ADMIN", async () => {
    const { token } = await seedAuthed("ADMIN");
    const res = await request(app)
      .delete("/tenants/logo")
      .set("Authorization", `Bearer ${token}`);
    expect(res.status).toBe(403);
  });
});
