import rateLimit, { type Options } from "express-rate-limit";
import { config } from "../config.js";

// Two named limiters for two abuse profiles:
//   - loginLimiter (5/min) — login, forgot-password, admin login. Defends
//     against credential stuffing + reset-spam enumeration.
//   - signupLimiter (10/min) — signup, accept-invite, reset-password. Higher
//     burst tolerance for legitimate cohort traffic (marketing landings,
//     invite acceptance bursts) while still blocking abuse.
//
// Both are IP-keyed via express-rate-limit's default (req.ip + trust proxy).
// Skipped wholesale in tests so unrelated suites don't inherit a 5/min cap.
const baseOptions: Pick<
  Options,
  "windowMs" | "standardHeaders" | "legacyHeaders" | "skip" | "handler"
> = {
  windowMs: 60_000,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  // Read `config.env` per-request (not at module load) so tests can flip to
  // 'production' temporarily and verify the limiter actually fires.
  skip: () => config.env === "test",
  handler: (_req, res) => {
    res.status(429).json({
      success: false,
      error: {
        code: "RATE_LIMITED",
        message: "Too many requests. Try again in a minute.",
      },
    });
  },
};

export const loginLimiter = rateLimit({ ...baseOptions, limit: 5 });
export const signupLimiter = rateLimit({ ...baseOptions, limit: 10 });
