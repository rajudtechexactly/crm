import bcrypt from "bcryptjs";
import { rawPrisma } from "../../shared/db-escape.js";
import { config } from "../../shared/config.js";
import { logger } from "../../shared/logger.js";

/**
 * Idempotent first-boot seed for the platform admin realm.
 *
 * Runs on every API boot but only inserts if BOTH:
 *   1. `platform_admins` is empty (count = 0), and
 *   2. `PLATFORM_ADMIN_BOOTSTRAP_EMAIL` and `_PASSWORD` are both set.
 *
 * After the first admin exists, the env vars are ignored — additional admins
 * are created out-of-band (manual SQL today; future `/admin/admins` UI).
 */
export async function bootstrapPlatformAdmin(): Promise<void> {
  const email = config.platformAdminBootstrapEmail;
  const password = config.platformAdminBootstrapPassword;
  if (!email || !password) return;

  const raw = rawPrisma();
  const count = await raw.platformAdmin.count();
  if (count > 0) return;

  const passwordHash = await bcrypt.hash(password, config.bcryptRounds);
  await raw.platformAdmin.create({
    data: { email, passwordHash, name: "Platform Admin" },
  });
  logger.info({ email }, "platform admin bootstrapped");
}
