import bcrypt from "bcryptjs";
import { prisma } from "../../shared/db.js";
import { emailService } from "../../shared/email/EmailService.js";
import { AppError, Errors } from "../../shared/errors.js";
import { config } from "../../shared/config.js";
import { signAccess } from "../../shared/jwt.js";
import type {
  CurrentUser,
  LoginInput,
  LoginResponse,
  Role,
  SignupInput,
  SignupResponse,
} from "@crm/shared-types";
import { createWithOwner, sha256 } from "../tenants/repo.js";

function toCurrentUser(u: {
  id: string;
  email: string;
  role: string;
  tenantId: string;
}): CurrentUser {
  return { id: u.id, email: u.email, role: u.role as Role, tenantId: u.tenantId };
}

export async function signup(input: SignupInput): Promise<SignupResponse> {
  const db = prisma();

  const existing = await db.user.findFirst({ where: { email: input.email } });
  if (existing) {
    throw Errors.conflict("EMAIL_IN_USE", "An account with this email already exists");
  }

  const { tenantId, userId, rawToken } = await db.$transaction(async (tx) => {
    const created = await createWithOwner(tx, input);
    const verifyUrl = `${config.appUrl}/verify-email?token=${created.rawToken}`;
    await emailService().send("verify-email", input.email, {
      orgName: input.orgName,
      verifyUrl,
    });
    return created;
  });

  void rawToken;
  return { tenantId, userId };
}

export async function verifyEmail(rawToken: string): Promise<{ userId: string }> {
  const db = prisma();
  const row = await db.emailVerificationToken.findUnique({
    where: { tokenHash: sha256(rawToken) },
  });
  if (!row) throw new AppError("TOKEN_INVALID", 400, "Invalid verification token");
  if (row.usedAt) {
    throw new AppError("TOKEN_ALREADY_USED", 410, "Verification link already used");
  }
  if (row.expiresAt.getTime() <= Date.now()) {
    throw new AppError("TOKEN_EXPIRED", 410, "Verification link has expired");
  }

  await db.$transaction(async (tx) => {
    await tx.emailVerificationToken.update({
      where: { id: row.id },
      data: { usedAt: new Date() },
    });
    await tx.user.update({
      where: { id: row.userId },
      data: { isVerified: true },
    });
  });

  return { userId: row.userId };
}

export async function login(input: LoginInput): Promise<LoginResponse> {
  const db = prisma();
  const user = await db.user.findFirst({ where: { email: input.email } });

  const isValid =
    user !== null && (await bcrypt.compare(input.password, user.passwordHash));
  if (!user || !isValid) {
    throw new AppError("INVALID_CREDENTIALS", 401, "Invalid credentials");
  }
  if (!user.isVerified) {
    throw new AppError(
      "EMAIL_NOT_VERIFIED",
      403,
      "Please verify your email before signing in",
    );
  }

  const accessToken = signAccess({
    sub: user.id,
    tenantId: user.tenantId,
    role: user.role,
  });

  return { accessToken, user: toCurrentUser(user) };
}
