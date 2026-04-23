import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import express from "express";
import request from "supertest";
import { createApp } from "../../app.js";
import { rawPrisma } from "../db-escape.js";
import { signAccess } from "../jwt.js";
import { createWithOwner } from "../../modules/tenants/repo.js";
import { logger } from "../logger.js";
import { requestId } from "./requestId.js";
import { accessLog } from "./accessLog.js";
import { errorHandler } from "./errorHandler.js";

const app = createApp();

type LogCall = { args: unknown[]; level: "info" | "warn" | "error" };

function captureLogger(): {
  calls: LogCall[];
  restore: () => void;
} {
  const calls: LogCall[] = [];
  const info = vi
    .spyOn(logger, "info")
    .mockImplementation((...args: unknown[]) => {
      calls.push({ args, level: "info" });
      return undefined as never;
    });
  const warn = vi
    .spyOn(logger, "warn")
    .mockImplementation((...args: unknown[]) => {
      calls.push({ args, level: "warn" });
      return undefined as never;
    });
  const error = vi
    .spyOn(logger, "error")
    .mockImplementation((...args: unknown[]) => {
      calls.push({ args, level: "error" });
      return undefined as never;
    });
  return {
    calls,
    restore: () => {
      info.mockRestore();
      warn.mockRestore();
      error.mockRestore();
    },
  };
}

// Find the access-log line (the one tagged 'request') among all captured calls.
function findRequestLog(calls: LogCall[]): {
  payload: Record<string, unknown>;
  level: "info" | "warn" | "error";
} | null {
  for (const c of calls) {
    if (c.args[1] === "request") {
      return { payload: c.args[0] as Record<string, unknown>, level: c.level };
    }
  }
  return null;
}

let cap: ReturnType<typeof captureLogger>;
beforeEach(() => {
  cap = captureLogger();
});
afterEach(() => {
  cap.restore();
});

describe("accessLog — coverage", () => {
  it("/health is SKIPPED (no access log emitted)", async () => {
    await request(app).get("/health");
    expect(findRequestLog(cap.calls)).toBeNull();
  });

  it("404 unknown route → warn at request log; route falls back to raw path", async () => {
    const res = await request(app).get("/no-such-route");
    expect(res.status).toBe(404);
    const log = findRequestLog(cap.calls);
    expect(log).not.toBeNull();
    expect(log!.level).toBe("warn");
    expect(log!.payload).toMatchObject({
      method: "GET",
      route: "/no-such-route",
      status: 404,
      tenantId: null,
      userId: null,
    });
    expect(log!.payload.requestId).toEqual(expect.any(String));
    expect(log!.payload.durationMs).toEqual(expect.any(Number));
  });
});

describe("accessLog — level by status", () => {
  it("201 happy signup → info; route is the templated path", async () => {
    const res = await request(app).post("/auth/signup").send({
      name: "Acme Owner",
      email: "owner@acme.test",
      password: "Aa1bcdefghij",
      orgName: "Acme Co",
    });
    expect(res.status).toBe(201);
    const log = findRequestLog(cap.calls);
    expect(log).not.toBeNull();
    expect(log!.level).toBe("info");
    expect(log!.payload).toMatchObject({
      method: "POST",
      route: "/auth/signup",
      status: 201,
      tenantId: null,
      userId: null,
    });
    expect(log!.payload.requestId).toEqual(expect.any(String));
  });

  it("4xx (signup with empty body) → warn", async () => {
    const res = await request(app).post("/auth/signup").send({});
    expect(res.status).toBe(400);
    const log = findRequestLog(cap.calls);
    expect(log!.level).toBe("warn");
    expect(log!.payload.status).toBe(400);
  });
});

describe("accessLog — authed context", () => {
  it("authed request carries tenantId + userId", async () => {
    const t = await rawPrisma().$transaction((tx) =>
      createWithOwner(tx, {
        orgName: "Acme",
        email: "owner@acme.test",
        password: "Aa1bcdefghij",
      }),
    );
    await rawPrisma().user.update({
      where: { id: t.userId },
      data: { isVerified: true },
    });
    const token = signAccess({
      sub: t.userId,
      tenantId: t.tenantId,
      role: "OWNER",
    });

    const res = await request(app)
      .get("/auth/me")
      .set("Authorization", `Bearer ${token}`);
    expect(res.status).toBe(200);

    const log = findRequestLog(cap.calls);
    expect(log).not.toBeNull();
    expect(log!.payload).toMatchObject({
      method: "GET",
      route: "/auth/me",
      status: 200,
      tenantId: t.tenantId,
      userId: t.userId,
    });
  });
});

describe("accessLog — 5xx + stack trace", () => {
  // Synthetic boom-app exercises the error path without polluting the real
  // app's router. Mirrors the foundation test pattern from Story 6.1+.
  function buildBoomApp() {
    const a = express();
    a.use(requestId);
    a.use(accessLog);
    a.get("/boom", (_req, _res, next) => {
      next(new Error("boom-secret"));
    });
    a.use(errorHandler);
    return a;
  }

  it("5xx → access log at error AND errorHandler logs err with stack", async () => {
    const res = await request(buildBoomApp()).get("/boom");
    expect(res.status).toBe(500);

    // Two error-level lines should land:
    //   1) errorHandler: { err, path, requestId } "Unhandled error"
    //   2) accessLog:    { ..., status:500 } "request"
    const requestLog = findRequestLog(cap.calls);
    expect(requestLog).not.toBeNull();
    expect(requestLog!.level).toBe("error");
    expect(requestLog!.payload.status).toBe(500);
    expect(requestLog!.payload.route).toBe("/boom");

    // The errorHandler's separate logger.error call carries the Error so pino's
    // stdSerializers.err can serialize the stack. We assert on the raw call
    // because the serializer runs at write time inside pino, not in our test.
    const errorHandlerCall = cap.calls.find(
      (c) =>
        c.level === "error" &&
        c.args[1] === "Unhandled error" &&
        typeof c.args[0] === "object",
    );
    expect(errorHandlerCall).toBeDefined();
    const payload = errorHandlerCall!.args[0] as { err: Error; requestId: string };
    expect(payload.err).toBeInstanceOf(Error);
    expect(payload.err.stack).toContain("boom-secret");
    expect(payload.requestId).toBe(requestLog!.payload.requestId);
  });
});
