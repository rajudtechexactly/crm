import crypto from "node:crypto";
import type { InviteInput, MemberDTO, Role } from "@crm/shared-types";
import { prisma } from "../../shared/db.js";
import { config } from "../../shared/config.js";
import { AppError, Errors } from "../../shared/errors.js";
import { emailService } from "../../shared/email/EmailService.js";
import { hasRole } from "../../shared/rbac.js";
import { sha256 } from "../tenants/repo.js";

type Ctx = { userId: string; tenantId: string; role: Role };

function inviteExpiresAt(): Date {
  return new Date(Date.now() + config.inviteTtlDays * 24 * 60 * 60 * 1000);
}

export async function invite(ctx: Ctx, input: InviteInput): Promise<{ inviteId: string }> {
  // Privilege: only OWNER can invite an OWNER. (ADMIN gate on the route is already in place.)
  if (input.role === "OWNER" && ctx.role !== "OWNER") {
    throw new AppError(
      "CANNOT_INVITE_OWNER",
      403,
      "Only an OWNER can invite another OWNER",
    );
  }
  // Defense in depth — someone with role lower than ADMIN shouldn't reach here, but verify.
  if (!hasRole(ctx.role, "ADMIN")) {
    throw Errors.forbidden("Requires role ADMIN or higher");
  }

  const db = prisma();

  const existingMember = await db.user.findFirst({
    where: { tenantId: ctx.tenantId, email: input.email },
    select: { id: true },
  });
  if (existingMember) {
    throw new AppError(
      "ALREADY_MEMBER",
      409,
      "This email is already in your workspace",
    );
  }

  const tenant = await db.tenant.findUnique({
    where: { id: ctx.tenantId },
    select: { name: true },
  });
  const inviter = await db.user.findUnique({
    where: { id: ctx.userId },
    select: { email: true },
  });
  if (!tenant || !inviter) throw Errors.internal("invite-context-missing");

  const rawToken = crypto.randomBytes(32).toString("hex");
  const tokenHash = sha256(rawToken);
  const expiresAt = inviteExpiresAt();

  const acceptUrl = `${config.appUrl}/accept-invite?token=${rawToken}`;

  // Invite row + outbox enqueue in one tx — neither happens partially.
  // `tenantId` is auto-injected on the invite row by the Prisma extension
  // (which the tx client also runs through).
  const row = await db.$transaction(async (tx) => {
    const invite = await tx.invite.create({
      data: {
        email: input.email,
        name: input.name,
        role: input.role,
        tokenHash,
        invitedByUserId: ctx.userId,
        expiresAt,
      } as never,
    });
    await emailService().enqueue(
      "invite",
      input.email,
      {
        tenantName: tenant.name,
        invitedBy: inviter.email,
        role: input.role,
        acceptUrl,
        ttlDays: config.inviteTtlDays,
      },
      { client: tx as never },
    );
    return invite;
  });

  return { inviteId: row.id };
}

/**
 * Tenant member directory — used by the leads assignee picker (and any future
 * surface that needs to enumerate teammates). ADMIN+ sees everyone in the
 * tenant; MEMBER sees only themselves so we don't accidentally leak an admin
 * directory to non-privileged users.
 */
export async function listMembers(ctx: Ctx): Promise<MemberDTO[]> {
  const where = hasRole(ctx.role, "ADMIN")
    ? { tenantId: ctx.tenantId }
    : { tenantId: ctx.tenantId, id: ctx.userId };

  const rows = await prisma().user.findMany({
    where,
    select: { id: true, email: true, name: true, role: true },
    orderBy: { email: "asc" },
  });
  return rows;
}

export async function updateProfile(
  ctx: Ctx,
  input: { name: string },
): Promise<{ id: string; email: string; name: string | null; role: Role }> {
  const updated = await prisma().user.update({
    where: { id: ctx.userId },
    data: { name: input.name },
    select: { id: true, email: true, name: true, role: true },
  });
  return { ...updated, role: updated.role as Role };
}
