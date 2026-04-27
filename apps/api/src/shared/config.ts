import dotenv from "dotenv";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(here, "../../.env") });
dotenv.config({ path: path.resolve(here, "../../../../.env") });

function req(key: string, fallback?: string): string {
  const v = process.env[key] ?? fallback;
  if (v === undefined) throw new Error(`Missing env var: ${key}`);
  return v;
}

const env = process.env.NODE_ENV ?? "development";

// Tests connect to a separate database — never share storage with dev/prod.
// The harness in src/test/setup.ts truncates every business table in
// beforeEach, so pointing it at `DATABASE_URL` would wipe live data.
const databaseUrl =
  env === "test"
    ? req("DATABASE_URL_TEST", "postgres://postgres:techexactly@localhost:5432/crm_test")
    : req("DATABASE_URL", "postgres://crm:crm@localhost:5432/crm");

export const config = {
  env,
  apiPort: Number(process.env.API_PORT ?? 4000),
  // Story 6.4 — pino level. `LOG_LEVEL` env wins; otherwise quieter in prod.
  logLevel: process.env.LOG_LEVEL ?? (env === "production" ? "info" : "debug"),
  appUrl: req("APP_URL", "http://localhost:5173"),
  apiUrl: req("API_URL", "http://localhost:4000"),
  // Story 6.5 — comma-separated allowlist (e.g. "http://localhost:5173,https://app.example.com").
  // Single-value setups still work; the CSV form just gives prod multi-domain
  // (custom domains, staging) without a code change.
  corsOrigins: (process.env.CORS_ORIGIN ?? "http://localhost:5173")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean),
  databaseUrl,
  bcryptRounds: Number(process.env.BCRYPT_ROUNDS ?? 12),
  verifyTokenTtlHours: Number(process.env.VERIFY_TOKEN_TTL_HOURS ?? 24),
  resetTokenTtlHours: Number(process.env.RESET_TOKEN_TTL_HOURS ?? 1),
  inviteTtlDays: Number(process.env.INVITE_TTL_DAYS ?? 7),
  uploadsDir: process.env.UPLOADS_DIR ?? "./uploads",
  uploadsPublicBase: process.env.UPLOADS_PUBLIC_BASE ?? "/uploads",
  // Story 4.5 — daily Overdue sweep. Default 01:00 server time (typically IST
  // for the SMB target market). Uses node-cron (5-field) syntax.
  overdueCron: process.env.OVERDUE_CRON ?? "0 1 * * *",
  // Story 5.1 — first-boot platform admin. Only used if `platform_admins` is
  // empty AND both vars are set; subsequent boots no-op.
  platformAdminBootstrapEmail: process.env.PLATFORM_ADMIN_BOOTSTRAP_EMAIL ?? "",
  platformAdminBootstrapPassword: process.env.PLATFORM_ADMIN_BOOTSTRAP_PASSWORD ?? "",
  jwt: {
    accessSecret: req("JWT_ACCESS_SECRET", "dev-access-secret-change-me"),
    accessTtl: process.env.ACCESS_TTL ?? "7d",
  },
  smtp: {
    host: process.env.SMTP_HOST ?? "",
    port: Number(process.env.SMTP_PORT ?? 2525),
    user: process.env.SMTP_USER ?? "",
    pass: process.env.SMTP_PASS ?? "",
    from: process.env.EMAIL_FROM ?? "CRM <no-reply@crm.local>",
  },
  cloudinary: {
    cloudName: process.env.CLOUDINARY_CLOUD_NAME ?? "",
    apiKey: process.env.CLOUDINARY_API_KEY ?? "",
    apiSecret: process.env.CLOUDINARY_API_SECRET ?? "",
    folder: process.env.CLOUDINARY_FOLDER ?? "crm-saas/logos",
  },
  // Story 8.1+8.2 — Stripe (hosted Checkout). Empty values mean Stripe routes
  // throw STRIPE_NOT_CONFIGURED but the rest of the API still boots — devs
  // can pull main without keys and manual payments still work.
  stripe: {
    secretKey: process.env.STRIPE_SECRET_KEY ?? "",
    webhookSecret: process.env.STRIPE_WEBHOOK_SECRET ?? "",
  },
  // Story 9.3 — SMS via Twilio. Empty creds → factory in SmsTransport falls
  // back to ConsoleSmsTransport (logs only). Non-+91 numbers still go through
  // Twilio but log a `warn` so ops sees international (more-expensive) sends.
  sms: {
    twilio: {
      accountSid: process.env.TWILIO_ACCOUNT_SID ?? "",
      authToken: process.env.TWILIO_AUTH_TOKEN ?? "",
      fromNumber: process.env.TWILIO_FROM_NUMBER ?? "",
    },
  },
  // Story 11.1+11.2+11.3 — RabbitMQ event bus. `enabled=false` makes
  // RabbitConnection.connect() a no-op (poller skips ticks, consumers don't
  // start) so unrelated tests / scripts boot without a broker. The default
  // remains true; turn it off explicitly per-process.
  rabbitmq: {
    enabled:
      (process.env.RABBITMQ_ENABLED ?? "true").toLowerCase() !== "false" &&
      env !== "test",
    url: process.env.RABBITMQ_URL ?? "amqp://crm:crm@localhost:5672",
    publisherConfirms:
      (process.env.RABBITMQ_PUBLISHER_CONFIRMS ?? "true").toLowerCase() !==
      "false",
    reconnectMaxAttempts: Number(
      process.env.RABBITMQ_RECONNECT_MAX_ATTEMPTS ?? 5,
    ),
  },
} as const;

export const isTest = config.env === "test";
