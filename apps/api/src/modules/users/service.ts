import crypto from "node:crypto";
import type {
  InviteInput,
  MemberDTO,
  Role,
  UpdateMemberInput,
} from "@crm/shared-types";
import { prisma } from "../../shared/db.js";
import { rawPrisma } from "../../shared/db-escape.js";
import { config } from "../../shared/config.js";
import { AppError, Errors } from "../../shared/errors.js";
import { emailService } from "../../shared/email/EmailService.js";
import { hasRole } from "../../shared/rbac.js";
import { runIncludeDeleted } from "../../shared/softDelete.js";
import { invalidateAuthCache } from "../../shared/middleware/requireAuth.js";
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

const MEMBER_SELECT = {
  id: true,
  email: true,
  name: true,
  role: true,
  phoneNumber: true,
  isVerified: true,
  createdAt: true,
  deletedAt: true,
  deletedByUserId: true,
} as const;

type MemberRow = {
  id: string;
  email: string;
  name: string | null;
  role: string;
  phoneNumber: string | null;
  isVerified: boolean;
  createdAt: Date;
  deletedAt: Date | null;
  deletedByUserId: string | null;
};

function toMemberDto(row: MemberRow): MemberDTO {
  return {
    id: row.id,
    email: row.email,
    name: row.name,
    role: row.role as Role,
    phoneNumber: row.phoneNumber,
    isVerified: row.isVerified,
    createdAt: row.createdAt.toISOString(),
    deletedAt: row.deletedAt ? row.deletedAt.toISOString() : null,
    deletedByUserId: row.deletedByUserId,
  };
}

/**
 * Tenant member directory — used by the leads assignee picker AND the
 * Story 15.1 Team page. ADMIN+ sees everyone in the tenant; MEMBER sees
 * only themselves so we don't leak an admin directory to non-privileged
 * users. ADMIN+ can pass `includeDeleted` to see soft-deleted members
 * (the Team page's "Removed" tab uses this).
 */
export async function listMembers(
  ctx: Ctx,
  opts: { includeDeleted?: boolean } = {},
): Promise<MemberDTO[]> {
  const where = hasRole(ctx.role, "ADMIN")
    ? { tenantId: ctx.tenantId }
    : { tenantId: ctx.tenantId, id: ctx.userId };

  const includeDeleted = !!opts.includeDeleted && hasRole(ctx.role, "ADMIN");
  const run = async () =>
    prisma().user.findMany({
      where,
      select: MEMBER_SELECT,
      orderBy: { email: "asc" },
    });
  const rows = includeDeleted ? await runIncludeDeleted(run) : await run();
  return rows.map((r) => toMemberDto(r as unknown as MemberRow));
}

/**
 * Story 15.1 — admin-edits-other-member endpoint. Enforces every guard
 * from plan §2.4: OWNER promotion / demotion is OWNER-only, last-OWNER
 * guard, no self-role-edit.
 */
export async function updateMember(
  ctx: Ctx,
  targetId: string,
  input: UpdateMemberInput,
): Promise<MemberDTO> {
  if (!hasRole(ctx.role, "ADMIN")) {
    throw Errors.forbidden("Requires role ADMIN or higher");
  }
  return rawPrisma().$transaction(async (tx) => {
    const target = await tx.user.findFirst({
      where: { id: targetId, tenantId: ctx.tenantId, deletedAt: null },
      select: { id: true, role: true },
    });
    if (!target) throw Errors.notFound("Member not found");

    const isSelf = target.id === ctx.userId;
    const wantsRoleChange =
      input.role !== undefined && input.role !== target.role;

    if (isSelf && wantsRoleChange) {
      throw new AppError(
        "CANNOT_EDIT_SELF_ROLE",
        422,
        "You can't change your own role. Ask another OWNER to do it.",
      );
    }

    if (wantsRoleChange) {
      const movingFromOwner = target.role === "OWNER";
      const movingToOwner = input.role === "OWNER";
      if ((movingFromOwner || movingToOwner) && ctx.role !== "OWNER") {
        throw new AppError(
          "CANNOT_INVITE_OWNER",
          403,
          "Only an OWNER can promote to or demote from OWNER",
        );
      }
      if (movingFromOwner) {
        const remainingOwners = await tx.user.count({
          where: {
            tenantId: ctx.tenantId,
            role: "OWNER",
            id: { not: target.id },
            deletedAt: null,
          },
        });
        if (remainingOwners === 0) {
          throw new AppError(
            "LAST_OWNER_PROTECTED",
            422,
            "Can't demote the last OWNER. Promote someone else to OWNER first.",
          );
        }
      }
    }

    const data: { name?: string; role?: Role } = {};
    if (input.name !== undefined) data.name = input.name;
    if (input.role !== undefined) data.role = input.role;
    const updated = await tx.user.update({
      where: { id: target.id },
      data,
      select: MEMBER_SELECT,
    });
    return toMemberDto(updated as unknown as MemberRow);
  });
}

/**
 * Story 15.1 — soft-delete a teammate. Self-target refused (footgun);
 * last-OWNER refused.
 */
export async function softDeleteMember(
  ctx: Ctx,
  targetId: string,
): Promise<void> {
  if (!hasRole(ctx.role, "ADMIN")) {
    throw Errors.forbidden("Requires role ADMIN or higher");
  }
  if (targetId === ctx.userId) {
    throw new AppError(
      "CANNOT_DELETE_SELF",
      422,
      "You can't remove yourself from the workspace.",
    );
  }
  await rawPrisma().$transaction(async (tx) => {
    const target = await tx.user.findFirst({
      where: { id: targetId, tenantId: ctx.tenantId, deletedAt: null },
      select: { id: true, role: true },
    });
    if (!target) throw Errors.notFound("Member not found");

    if (target.role === "OWNER") {
      // Only OWNER can remove another OWNER.
      if (ctx.role !== "OWNER") {
        throw new AppError(
          "CANNOT_INVITE_OWNER",
          403,
          "Only an OWNER can remove another OWNER",
        );
      }
      const remainingOwners = await tx.user.count({
        where: {
          tenantId: ctx.tenantId,
          role: "OWNER",
          id: { not: target.id },
          deletedAt: null,
        },
      });
      if (remainingOwners === 0) {
        throw new AppError(
          "LAST_OWNER_PROTECTED",
          422,
          "Can't remove the last OWNER. Promote someone else to OWNER first.",
        );
      }
    }
    await tx.user.update({
      where: { id: target.id },
      data: { deletedAt: new Date(), deletedByUserId: ctx.userId },
    });
  });
  // Invalidate the auth-cache entry so the user can't keep using their
  // current JWT for up to 60s post-delete.
  invalidateAuthCache(targetId);
}

/**
 * Story 15.1 — restore a soft-deleted member. Returns 409 if a non-deleted
 * row with the same (tenantId, email) was created in the meantime.
 */
export async function restoreMember(
  ctx: Ctx,
  targetId: string,
): Promise<MemberDTO> {
  if (!hasRole(ctx.role, "ADMIN")) {
    throw Errors.forbidden("Requires role ADMIN or higher");
  }
  return runIncludeDeleted(async () =>
    rawPrisma().$transaction(async (tx) => {
      const target = await tx.user.findFirst({
        where: { id: targetId, tenantId: ctx.tenantId },
        select: { id: true, email: true, deletedAt: true },
      });
      if (!target || target.deletedAt === null) {
        throw Errors.notFound("Removed member not found");
      }
      // Look for a fresh row that took the email while this one was deleted.
      const conflict = await tx.user.findFirst({
        where: {
          tenantId: ctx.tenantId,
          email: target.email,
          deletedAt: null,
          id: { not: target.id },
        },
        select: { id: true },
      });
      if (conflict) {
        throw new AppError(
          "EMAIL_TAKEN",
          409,
          "Another active member already uses this email. Remove that account first.",
        );
      }
      const restored = await tx.user.update({
        where: { id: target.id },
        data: { deletedAt: null, deletedByUserId: null },
        select: MEMBER_SELECT,
      });
      return toMemberDto(restored as unknown as MemberRow);
    }),
  );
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
