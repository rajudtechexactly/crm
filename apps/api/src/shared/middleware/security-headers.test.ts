import { afterEach, describe, expect, it } from "vitest";
import request from "supertest";
import { createApp } from "../../app.js";
import { config } from "../config.js";

const app = createApp();

describe("Helmet — security headers", () => {
  it("GET /health carries Helmet's default protective headers", async () => {
    const res = await request(app).get("/health");
    expect(res.headers["x-content-type-options"]).toBe("nosniff");
    expect(res.headers["x-dns-prefetch-control"]).toBe("off");
    // CORP is intentionally relaxed in app.ts so the SPA can <img src> /uploads.
    expect(res.headers["cross-origin-resource-policy"]).toBe("cross-origin");
    // X-Frame-Options is set by Helmet's frameguard middleware.
    expect(res.headers["x-frame-options"]).toBe("SAMEORIGIN");
  });

  it("GET /health does NOT leak X-Powered-By", async () => {
    const res = await request(app).get("/health");
    expect(res.headers["x-powered-by"]).toBeUndefined();
  });
});

describe("CORS — allowlist", () => {
  it("allowed Origin → ACAO header echoes the origin", async () => {
    const res = await request(app)
      .get("/health")
      .set("Origin", "http://localhost:5173");
    expect(res.headers["access-control-allow-origin"]).toBe(
      "http://localhost:5173",
    );
  });

  it("disallowed Origin → no ACAO header (browser will block)", async () => {
    const res = await request(app)
      .get("/health")
      .set("Origin", "https://evil.example.com");
    expect(res.headers["access-control-allow-origin"]).toBeUndefined();
    // Same-origin status still 200 — the body lands; the browser is what
    // refuses to expose it to JS without ACAO.
    expect(res.status).toBe(200);
  });
});

describe("loginLimiter — 5/min trips on the 6th attempt", () => {
  // The shared limiter skips when `config.env === "test"` (so unrelated
  // suites don't inherit a 5/min cap). We flip env to "production" for the
  // duration of this test, build a fresh app so the limiter's in-memory store
  // is empty, and restore afterwards.
  const originalEnv = config.env;

  afterEach(() => {
    (config as { env: string }).env = originalEnv;
  });

  it("6th login from same IP within a minute → 429 RATE_LIMITED envelope", async () => {
    (config as { env: string }).env = "production";
    const freshApp = createApp();

    // 5 allowed attempts (all 401 — wrong creds; the limiter increments
    // regardless of response status).
    for (let i = 0; i < 5; i++) {
      const r = await request(freshApp)
        .post("/auth/login")
        .send({ email: `attacker${i}@example.com`, password: "Whatever1!" });
      expect(r.status).toBe(401);
    }

    // 6th request → blocked by the limiter, never reaches the controller.
    const res = await request(freshApp)
      .post("/auth/login")
      .send({ email: "attacker5@example.com", password: "Whatever1!" });

    expect(res.status).toBe(429);
    expect(res.body).toEqual({
      success: false,
      error: {
        code: "RATE_LIMITED",
        message: "Too many requests. Try again in a minute.",
      },
    });
  });
});
