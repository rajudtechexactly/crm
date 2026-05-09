import crypto from "node:crypto";
import bcrypt from "bcryptjs";
import { prisma } from "../../shared/db.js";
// Public flows discover a tenant FROM the token, so they must bypass the
// tenant-scope extension for the invite lookup + the user/invite writes that
// follow. See shared/db-escape.ts for policy.
import { rawPrisma } from "../../shared/db-escape.js";
import { emailService } from "../../shared/email/EmailService.js";
import { AppError, Errors } from "../../shared/errors.js";
import { config } from "../../shared/config.js";
import { signAccess } from "../../shared/jwt.js";
import type {
  AcceptInviteInput,
  CurrentUser,
  ForgotPasswordInput,
  InviteInfo,
  LoginInput,
  LoginResponse,
  ResetPasswordInput,
  Role,
  SignupInput,
  SignupResponse,
} from "@crm/shared-types";
import { createWithOwner, sha256 } from "../tenants/repo.js";

function toCurrentUser(u: {
  id: string;
  email: string;
  name: string | null;
  role: string;
  tenantId: string;
}): CurrentUser {
  return {
    id: u.id,
    email: u.email,
    name: u.name,
    role: u.role as Role,
    tenantId: u.tenantId,
  };
}

export async function signup(input: SignupInput): Promise<SignupResponse> {
  const db = prisma();

  const existing = await db.user.findFirst({ where: { email: input.email } });
  if (existing) {
    throw Errors.conflict("EMAIL_IN_USE", "An account with this email already exists");
  }

  const { tenantId, userId } = await db.$transaction(async (tx) => {
    const created = await createWithOwner(tx, input);
    const verifyUrl = `${config.appUrl}/verify-email?token=${created.rawToken}`;
    // Enqueue inside the same tx — outbox row appears iff the tenant + user
    // commit. Worker delivers it asynchronously.
    await emailService().enqueue(
      "verify-email",
      input.email,
      { orgName: input.orgName, verifyUrl },
      { client: tx as never },
    );
    return created;
  });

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

export async function requestPasswordReset(input: ForgotPasswordInput): Promise<void> {
  const db = prisma();
  const user = await db.user.findFirst({ where: { email: input.email } });
  if (!user) return; // anti-enumeration: silent no-op

  const rawToken = crypto.randomBytes(32).toString("hex");
  const expiresAt = new Date(
    Date.now() + config.resetTokenTtlHours * 60 * 60 * 1000,
  );
  const resetUrl = `${config.appUrl}/reset-password?token=${rawToken}`;

  // Token + outbox row in one tx — both land or neither does.
  await db.$transaction(async (tx) => {
    await tx.passwordResetToken.create({
      data: {
        userId: user.id,
        tokenHash: sha256(rawToken),
        expiresAt,
      },
    });
    await emailService().enqueue(
      "reset-password",
      input.email,
      { resetUrl, ttlHours: config.resetTokenTtlHours },
      { client: tx as never },
    );
  });
}

export async function resetPassword(input: ResetPasswordInput): Promise<void> {
  const db = prisma();
  const row = await db.passwordResetToken.findUnique({
    where: { tokenHash: sha256(input.token) },
  });
  if (!row) throw new AppError("TOKEN_INVALID", 410, "Invalid reset link");
  if (row.usedAt) {
    throw new AppError("TOKEN_ALREADY_USED", 410, "Reset link already used");
  }
  if (row.expiresAt.getTime() <= Date.now()) {
    throw new AppError("TOKEN_EXPIRED", 410, "Reset link has expired");
  }

  const newHash = await bcrypt.hash(input.password, config.bcryptRounds);

  await db.$transaction([
    db.user.update({
      where: { id: row.userId },
      data: { passwordHash: newHash },
    }),
    db.passwordResetToken.update({
      where: { id: row.id },
      data: { usedAt: new Date() },
    }),
    // Sibling revoke: kill all other unused reset tokens for this user.
    db.passwordResetToken.updateMany({
      where: { userId: row.userId, usedAt: null, id: { not: row.id } },
      data: { usedAt: new Date() },
    }),
  ]);
}

export async function getInviteInfo(rawToken: string): Promise<InviteInfo> {
  // Public endpoint — tenant is discovered FROM the token, so the scoped
  // client can't be used (no req.context yet). See shared/db-escape.ts.
  const raw = rawPrisma();
  const row = await raw.invite.findUnique({
    where: { tokenHash: sha256(rawToken) },
    include: {
      tenant: { select: { name: true } },
      invitedBy: { select: { email: true } },
    },
  });
  if (!row) throw new AppError("TOKEN_INVALID", 410, "Invalid invite link");
  if (row.usedAt) {
    throw new AppError("TOKEN_ALREADY_USED", 410, "Invite already accepted");
  }
  if (row.expiresAt.getTime() <= Date.now()) {
    throw new AppError("TOKEN_EXPIRED", 410, "Invite has expired");
  }
  return {
    email: row.email,
    name: row.name,
    role: row.role as Role,
    tenantName: row.tenant.name,
    invitedBy: row.invitedBy.email,
  };
}

export async function acceptInvite(
  input: AcceptInviteInput,
): Promise<LoginResponse> {
  // Public endpoint — see comment in getInviteInfo.
  const raw = rawPrisma();
  const row = await raw.invite.findUnique({
    where: { tokenHash: sha256(input.token) },
  });
  if (!row) throw new AppError("TOKEN_INVALID", 410, "Invalid invite link");
  if (row.usedAt) {
    throw new AppError("TOKEN_ALREADY_USED", 410, "Invite already accepted");
  }
  if (row.expiresAt.getTime() <= Date.now()) {
    throw new AppError("TOKEN_EXPIRED", 410, "Invite has expired");
  }

  // Story 15.1 — check for both an active member AND a soft-deleted one.
  // Active match → 409 ALREADY_MEMBER. Soft-deleted match → revive the
  // existing row so deals/invoices/audit history re-attach to the same id.
  const existingActive = await raw.user.findFirst({
    where: { tenantId: row.tenantId, email: row.email, deletedAt: null },
    select: { id: true },
  });
  if (existingActive) {
    throw new AppError(
      "ALREADY_MEMBER",
      409,
      "This email is already part of the workspace",
    );
  }
  const existingDeleted = await raw.user.findFirst({
    where: { tenantId: row.tenantId, email: row.email, deletedAt: { not: null } },
    select: { id: true },
  });

  const passwordHash = await bcrypt.hash(input.password, config.bcryptRounds);

  const user = await raw.$transaction(async (tx) => {
    const created = existingDeleted
      ? await tx.user.update({
          where: { id: existingDeleted.id },
          data: {
            name: row.name,
            passwordHash,
            role: row.role,
            isVerified: true,
            deletedAt: null,
            deletedByUserId: null,
          },
        })
      : await tx.user.create({
          data: {
            tenantId: row.tenantId,
            email: row.email,
            name: row.name,
            passwordHash,
            role: row.role,
            isVerified: true,
          },
        });
    await tx.invite.update({
      where: { id: row.id },
      data: { usedAt: new Date() },
    });
    // Sibling revoke: kill all other open invites for same email+tenant.
    await tx.invite.updateMany({
      where: {
        tenantId: row.tenantId,
        email: row.email,
        usedAt: null,
        id: { not: row.id },
      },
      data: { usedAt: new Date() },
    });
    return created;
  });

  const accessToken = signAccess({
    sub: user.id,
    tenantId: user.tenantId,
    role: user.role,
  });
  return { accessToken, user: toCurrentUser(user) };
}

export async function getCurrentUser(userId: string): Promise<CurrentUser> {
  const db = prisma();
  const user = await db.user.findUnique({ where: { id: userId } });
  if (!user) throw Errors.unauthorized("User no longer exists");
  return toCurrentUser(user);
}

export async function login(input: LoginInput): Promise<LoginResponse> {
  const db = prisma();
  const user = await db.user.findFirst({ where: { email: input.email } });

  const isValid =
    user !== null && (await bcrypt.compare(input.password, user.passwordHash));
  if (!user || !isValid) {
    throw new AppError("INVALID_CREDENTIALS", 401, "Invalid credentials");
  }

  // Story 5.3 — suspended-tenant gate. Block login BEFORE the verify check
  // so suspended users don't get a misleading "verify your email" prompt.
  // rawPrisma — tenants table is parent-scoped, no tenant_id col.
  const tenant = await rawPrisma().tenant.findUnique({
    where: { id: user.tenantId },
    select: { suspendedAt: true },
  });
  if (tenant?.suspendedAt) {
    throw new AppError(
      "ACCOUNT_SUSPENDED",
      403,
      "Your account has been suspended. Contact support.",
    );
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
