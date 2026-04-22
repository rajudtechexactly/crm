import fs from "node:fs/promises";
import path from "node:path";
// rawPrisma() — Tenant is intentionally NOT in TENANT_SCOPED_MODELS; lookup is
// by primary key (the caller's own tenantId from JWT), and the route gate
// (`requireRole('OWNER')`) is the authority. Using the extended client would
// trip the auto-injection on a model that has no `tenantId` column.
import { rawPrisma } from "../../shared/db-escape.js";
import { config } from "../../shared/config.js";
import { Errors } from "../../shared/errors.js";
import { ALLOWED_LOGO_MIME } from "../../shared/upload.js";
import type { TenantSettings, TenantUpdateInput } from "@crm/shared-types";

type Ctx = { userId: string; tenantId: string; role: string };

const TENANT_SELECT = {
  id: true,
  name: true,
  gstin: true,
  address: true,
  logoUrl: true,
} as const;

type TenantRow = {
  id: string;
  name: string;
  gstin: string | null;
  address: string | null;
  logoUrl: string | null;
};

function toDto(row: TenantRow): TenantSettings {
  return row;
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
  if (input.address !== undefined) data.address = input.address === "" ? null : input.address;

  const row = await rawPrisma().tenant.update({
    where: { id: ctx.tenantId },
    data,
    select: TENANT_SELECT,
  });
  return toDto(row);
}

async function unlinkOtherLogos(tenantId: string, keep: string): Promise<void> {
  const dir = path.resolve(config.uploadsDir);
  for (const mime of ALLOWED_LOGO_MIME) {
    const ext = mime === "image/jpeg" ? "jpg" : mime.split("/")[1];
    const fname = `${tenantId}-logo.${ext}`;
    if (fname === keep) continue;
    await fs.unlink(path.join(dir, fname)).catch(() => undefined);
  }
}

export async function setLogo(
  ctx: Ctx,
  file: Express.Multer.File,
): Promise<TenantSettings> {
  await unlinkOtherLogos(ctx.tenantId, file.filename);
  const logoUrl = `${config.uploadsPublicBase}/${file.filename}`;
  const row = await rawPrisma().tenant.update({
    where: { id: ctx.tenantId },
    data: { logoUrl },
    select: TENANT_SELECT,
  });
  return toDto(row);
}

export async function deleteLogo(ctx: Ctx): Promise<TenantSettings> {
  await unlinkOtherLogos(ctx.tenantId, "");
  const row = await rawPrisma().tenant.update({
    where: { id: ctx.tenantId },
    data: { logoUrl: null },
    select: TENANT_SELECT,
  });
  return toDto(row);
}
