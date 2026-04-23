import { afterEach, describe, expect, it, vi } from "vitest";
import bcrypt from "bcryptjs";
import express from "express";
import request from "supertest";
import { createApp } from "../../app.js";
import { rawPrisma } from "../db-escape.js";
import { signAdminAccess } from "../jwt.js";
import { config } from "../config.js";
import { errorHandler } from "./errorHandler.js";
import { requestId } from "./requestId.js";
import { notFoundHandler } from "./notFoundHandler.js";
import { logger } from "../logger.js";

const app = createApp();

async function seedAdminToken(): Promise<string> {
  const hash = await bcrypt.hash("Admin1!Pass", 10);
  const row = await rawPrisma().platformAdmin.create({
    data: { email: "p@example.com", passwordHash: hash, name: "P" },
  });
  return signAdminAccess(row.id);
}

describe("API foundation — success envelope", () => {
  it("GET /health → { success:true, data:{ status:'ok' } } and round-trips X-Request-Id", async () => {
    const sent = "test-req-id-abc-123";
    const res = await request(app).get("/health").set("X-Request-Id", sent);

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ success: true, data: { status: "ok" } });
    expect(res.headers["x-request-id"]).toBe(sent);
  });

  it("mints an X-Request-Id when caller doesn't send one", async () => {
    const res = await request(app).get("/health");
    expect(res.headers["x-request-id"]).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/,
    );
  });
});

describe("API foundation — error envelope", () => {
  it("unknown route → 404 envelope { code:'NOT_FOUND' }", async () => {
    const res = await request(app).get("/no-such-route");
    expect(res.status).toBe(404);
    expect(res.body.success).toBe(false);
    expect(res.body.error.code).toBe("NOT_FOUND");
    expect(res.body.error.message).toBeTruthy();
  });

  it("AppError (404 from service) → status + envelope", async () => {
    const adminToken = await seedAdminToken();
    const res = await request(app)
      .post("/admin/tenants/00000000-0000-0000-0000-000000000000/suspend")
      .set("Authorization", `Bearer ${adminToken}`);
    expect(res.status).toBe(404);
    expect(res.body.success).toBe(false);
    expect(res.body.error.code).toBe("NOT_FOUND");
    expect(res.body.error.requestId).toEqual(expect.any(String));
  });
});

describe("API foundation — validation", () => {
  it("signup with empty body → 400 VALIDATION_ERROR listing ALL missing fields", async () => {
    const res = await request(app).post("/auth/signup").send({});
    expect(res.status).toBe(400);
    expect(res.body.success).toBe(false);
    expect(res.body.error.code).toBe("VALIDATION_ERROR");
    const fields = (res.body.error.details as Array<{ field: string }>).map(
      (d) => d.field,
    );
    for (const f of ["name", "email", "password", "orgName"]) {
      expect(fields).toContain(f);
    }
  });

  it("signup with bad email → 400 VALIDATION_ERROR with field-scoped detail", async () => {
    const res = await request(app).post("/auth/signup").send({
      name: "Acme Owner",
      email: "not-an-email",
      password: "Aa1bcdefghij",
      orgName: "Acme Co",
    });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("VALIDATION_ERROR");
    const emailIssue = (res.body.error.details as Array<{ field: string; message: string }>).find(
      (d) => d.field === "email",
    );
    expect(emailIssue).toBeDefined();
    expect(emailIssue!.message).toMatch(/email/i);
  });

  it("malformed JSON body → 400 INVALID_JSON envelope", async () => {
    const res = await request(app)
      .post("/auth/signup")
      .set("Content-Type", "application/json")
      .send("{not json");
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("INVALID_JSON");
  });

  it("non-UUID :id param → 400 VALIDATION_ERROR with { field:'id' }", async () => {
    const adminToken = await seedAdminToken();
    const res = await request(app)
      .get("/admin/tenants/not-a-uuid")
      .set("Authorization", `Bearer ${adminToken}`);
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("VALIDATION_ERROR");
    const idIssue = (res.body.error.details as Array<{ field: string; message: string }>).find(
      (d) => d.field === "id",
    );
    expect(idIssue).toBeDefined();
    expect(idIssue!.message).toMatch(/invalid id/i);
  });
});

describe("API foundation — unknown error redaction", () => {
  // Build a minimal sibling app that mounts a route which throws an unknown
  // Error, plus the same requestId + errorHandler chain. This avoids touching
  // the real router and keeps the test surgical.
  function buildBoomApp() {
    const a = express();
    a.use(requestId);
    a.get("/boom", (_req, _res, next) => {
      next(new Error("boom-secret-internal-detail"));
    });
    a.use(notFoundHandler);
    a.use(errorHandler);
    return a;
  }

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("dev → 500 envelope leaks the message (helpful while building)", async () => {
    const res = await request(buildBoomApp()).get("/boom");
    expect(res.status).toBe(500);
    expect(res.body.error.code).toBe("INTERNAL_ERROR");
    expect(res.body.error.message).toBe("boom-secret-internal-detail");
  });

  it("prod → 500 envelope redacts the message; full err logged with requestId", async () => {
    vi.spyOn(config, "env", "get").mockReturnValue("production");
    const errSpy = vi.spyOn(logger, "error").mockImplementation(() => undefined as never);

    const res = await request(buildBoomApp()).get("/boom");
    expect(res.status).toBe(500);
    expect(res.body.error.code).toBe("INTERNAL_ERROR");
    expect(res.body.error.message).toBe("Internal server error");
    expect(res.body.error.message).not.toContain("boom-secret-internal-detail");
    expect(res.body.error.requestId).toEqual(expect.any(String));

    // Logged line must carry the requestId so support can grep it.
    expect(errSpy).toHaveBeenCalled();
    const logArgs = errSpy.mock.calls[0]![0] as { requestId?: string; err?: unknown };
    expect(logArgs.requestId).toBe(res.body.error.requestId);
    expect(logArgs.err).toBeInstanceOf(Error);
  });
});
