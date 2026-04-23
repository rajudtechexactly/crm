import bcrypt from "bcryptjs";
import { rawPrisma } from "../../../shared/db-escape.js";
import { signAdminAccess } from "../../../shared/jwt.js";
import { AppError, Errors } from "../../../shared/errors.js";
import type {
  AdminLoginInput,
  AdminLoginResponse,
  PlatformAdminMe,
} from "@crm/shared-types";

function toMe(a: { id: string; email: string; name: string | null }): PlatformAdminMe {
  return { id: a.id, email: a.email, name: a.name };
}

export async function login(input: AdminLoginInput): Promise<AdminLoginResponse> {
  const raw = rawPrisma();
  const admin = await raw.platformAdmin.findUnique({
    where: { email: input.email },
  });

  const isValid =
    admin !== null && (await bcrypt.compare(input.password, admin.passwordHash));
  if (!admin || !isValid) {
    throw new AppError("INVALID_CREDENTIALS", 401, "Invalid credentials");
  }
  if (!admin.isActive) {
    throw new AppError("ADMIN_DEACTIVATED", 403, "Admin account is deactivated");
  }

  const accessToken = signAdminAccess(admin.id);
  return { accessToken, admin: toMe(admin) };
}

export async function getCurrentAdmin(adminId: string): Promise<PlatformAdminMe> {
  const raw = rawPrisma();
  const admin = await raw.platformAdmin.findUnique({ where: { id: adminId } });
  if (!admin) throw Errors.unauthorized("Admin no longer exists");
  return toMe(admin);
}
