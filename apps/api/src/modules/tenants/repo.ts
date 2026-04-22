import crypto from "node:crypto";
import bcrypt from "bcryptjs";
import { Role } from "@crm/db";
import { config } from "../../shared/config.js";

/**
 * Transaction client passed into `createWithOwner` comes from either the
 * extended Prisma client or the raw one — their tx types diverge at the TS
 * level (extensions wrap every delegate), so the parameter is typed loosely
 * to stay compatible with both callers.
 */
type Tx = any;

export type CreateWithOwnerInput = {
  orgName: string;
  email: string;
  password: string;
  name?: string;
};

export type CreateWithOwnerResult = {
  tenantId: string;
  userId: string;
  rawToken: string;
  tokenExpiresAt: Date;
};

export function sha256(raw: string): string {
  return crypto.createHash("sha256").update(raw).digest("hex");
}

export async function createWithOwner(
  tx: Tx,
  input: CreateWithOwnerInput,
): Promise<CreateWithOwnerResult> {
  const tenant = await tx.tenant.create({ data: { name: input.orgName } });

  const passwordHash = await bcrypt.hash(input.password, config.bcryptRounds);
  const user = await tx.user.create({
    data: {
      tenantId: tenant.id,
      email: input.email,
      name: input.name ?? null,
      passwordHash,
      role: Role.OWNER,
      isVerified: false,
    },
  });

  const rawToken = crypto.randomBytes(32).toString("hex");
  const tokenHash = sha256(rawToken);
  const expiresAt = new Date(
    Date.now() + config.verifyTokenTtlHours * 60 * 60 * 1000,
  );

  await tx.emailVerificationToken.create({
    data: { userId: user.id, tokenHash, expiresAt },
  });

  return {
    tenantId: tenant.id,
    userId: user.id,
    rawToken,
    tokenExpiresAt: expiresAt,
  };
}
