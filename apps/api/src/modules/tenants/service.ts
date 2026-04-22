// rawPrisma() — Tenant is intentionally NOT in TENANT_SCOPED_MODELS; lookup is
// by primary key (the caller's own tenantId from JWT), and the route gate
// (`requireRole('OWNER')`) is the authority. Using the extended client would
// trip the auto-injection on a model that has no `tenantId` column.
import { rawPrisma } from "../../shared/db-escape.js";
import { Errors } from "../../shared/errors.js";
import { logger } from "../../shared/logger.js";
import { fileStorage } from "../../shared/storage/FileStorage.js";
import type { TenantSettings, TenantUpdateInput } from "@crm/shared-types";

type Ctx = { userId: string; tenantId: string; role: string };

const TENANT_SELECT = {
  id: true,
  name: true,
  gstin: true,
  address: true,
  logoUrl: true,
  logoPublicId: true,
} as const;

type TenantRow = {
  id: string;
  name: string;
  gstin: string | null;
  address: string | null;
  logoUrl: string | null;
  logoPublicId: string | null;
};

function toDto(row: TenantRow): TenantSettings {
  return {
    id: row.id,
    name: row.name,
    gstin: row.gstin,
    address: row.address,
    logoUrl: row.logoUrl,
  };
}

export async function getSettings(ctx: Ctx): Promise<TenantSettings> {
  const row = await rawPrisma().tenant.findUnique({
    where: { id: ctx.tenantId },
    select: TENANT_SELECT,
  });
  if (!row) throw Errors.notFound("Tenant not found");
  return toDto(row);
}

export async function updateSettings(
  ctx: Ctx,
  input: TenantUpdateInput,
): Promise<TenantSettings> {
  const data: { name: string; gstin?: string | null; address?: string | null } = {
    name: input.name,
  };
  if (input.gstin !== undefined) data.gstin = input.gstin === "" ? null : input.gstin;
  if (input.address !== undefined)
    data.address = input.address === "" ? null : input.address;

  const row = await rawPrisma().tenant.update({
    where: { id: ctx.tenantId },
    data,
    select: TENANT_SELECT,
  });
  return toDto(row);
}

export async function setLogo(
  ctx: Ctx,
  file: Express.Multer.File,
): Promise<TenantSettings> {
  // Cloudinary's `overwrite: true` + stable per-tenant public_id replaces the
  // asset in place, but the previous publicId may live under a *different*
  // path (e.g. a different folder if the env was reconfigured). We capture
  // the old id before update and best-effort destroy it after.
  const previous = await rawPrisma().tenant.findUnique({
    where: { id: ctx.tenantId },
    select: { logoPublicId: true },
  });

  const { url, publicId } = await fileStorage().uploadLogo({
    buffer: file.buffer,
    mimeType: file.mimetype,
    tenantId: ctx.tenantId,
  });

  const row = await rawPrisma().tenant.update({
    where: { id: ctx.tenantId },
    data: { logoUrl: url, logoPublicId: publicId },
    select: TENANT_SELECT,
  });

  // Fire-and-forget cleanup for a stale public_id from a previous folder.
  if (previous?.logoPublicId && previous.logoPublicId !== publicId) {
    void fileStorage()
      .deleteLogo(previous.logoPublicId)
      .catch((err) =>
        logger.warn(
          { err, publicId: previous.logoPublicId },
          "stale logo cleanup failed",
        ),
      );
  }
  return toDto(row);
}

export async function deleteLogo(ctx: Ctx): Promise<TenantSettings> {
  const previous = await rawPrisma().tenant.findUnique({
    where: { id: ctx.tenantId },
    select: { logoPublicId: true },
  });

  const row = await rawPrisma().tenant.update({
    where: { id: ctx.tenantId },
    data: { logoUrl: null, logoPublicId: null },
    select: TENANT_SELECT,
  });

  if (previous?.logoPublicId) {
    // Best effort — even if Cloudinary destroy fails, we've already cleared
    // the DB pointer so the asset stops being served.
    await fileStorage()
      .deleteLogo(previous.logoPublicId)
      .catch((err) =>
        logger.warn(
          { err, publicId: previous.logoPublicId },
          "logo destroy failed",
        ),
      );
  }
  return toDto(row);
}
