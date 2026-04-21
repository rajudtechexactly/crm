import { describe, it, expect } from "vitest";
import crypto from "node:crypto";
import { prisma } from "./db.js";
import { rawPrisma } from "./db-escape.js";
import { runInTenantContext } from "./tenantContext.js";
import { createWithOwner, sha256 } from "../modules/tenants/repo.js";
import type { Role } from "@crm/shared-types";

async function seedTenantWithInvite(
  orgName: string,
  email = "owner@example.com",
): Promise<{ tenantId: string; userId: string; inviteId: string; email: string }> {
  const db = rawPrisma();
  const { userId, tenantId } = await db.$transaction((tx) =>
    createWithOwner(tx, {
      orgName,
      email: `${orgName.toLowerCase()}-owner@example.com`,
      password: "Aa1bcdefghij",
    }),
  );
  const invited = `${orgName.toLowerCase()}-invitee@example.com`;
  const invite = await db.invite.create({
    data: {
      tenantId,
      email: invited,
      role: "MEMBER" as Role,
      tokenHash: sha256(crypto.randomBytes(16).toString("hex")),
      invitedByUserId: userId,
      expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
    },
  });
  return { tenantId, userId, inviteId: invite.id, email: invited };
}

describe("tenant-scope Prisma extension", () => {
  it("findMany in tenant A's context returns only A's invites", async () => {
    const a = await seedTenantWithInvite("Alpha");
    const b = await seedTenantWithInvite("Bravo");

    const rowsA = await runInTenantContext(
      { tenantId: a.tenantId, userId: a.userId, role: "OWNER" },
      async () => prisma().invite.findMany(),
    );
    expect(rowsA).toHaveLength(1);
    expect(rowsA[0]!.id).toBe(a.inviteId);

    const rowsB = await runInTenantContext(
      { tenantId: b.tenantId, userId: b.userId, role: "OWNER" },
      async () => prisma().invite.findMany(),
    );
    expect(rowsB).toHaveLength(1);
    expect(rowsB[0]!.id).toBe(b.inviteId);
  });

  it("findFirst in A's context cannot find B's row by id", async () => {
    const a = await seedTenantWithInvite("Alpha");
    const b = await seedTenantWithInvite("Bravo");

    const leaked = await runInTenantContext(
      { tenantId: a.tenantId, userId: a.userId, role: "OWNER" },
      async () => prisma().invite.findFirst({ where: { id: b.inviteId } }),
    );
    expect(leaked).toBeNull();
  });

  it("updateMany in A's context cannot touch B's rows", async () => {
    const a = await seedTenantWithInvite("Alpha");
    const b = await seedTenantWithInvite("Bravo");

    await runInTenantContext(
      { tenantId: a.tenantId, userId: a.userId, role: "OWNER" },
      async () => prisma().invite.updateMany({ data: { usedAt: new Date() } }),
    );

    const bRow = await rawPrisma().invite.findUnique({
      where: { id: b.inviteId },
    });
    expect(bRow?.usedAt).toBeNull();
  });

  it("create in A's context stamps the row with A's tenantId", async () => {
    const a = await seedTenantWithInvite("Alpha");

    const created = await runInTenantContext(
      { tenantId: a.tenantId, userId: a.userId, role: "OWNER" },
      async () =>
        // `tenantId` intentionally omitted — the extension injects it at runtime.
        // Cast to `never` to bypass Prisma's strict input type.
        prisma().invite.create({
          data: {
            email: "another@example.com",
            role: "MEMBER" as Role,
            tokenHash: sha256("brand-new-raw-token-xxx"),
            invitedByUserId: a.userId,
            expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
          } as never,
        }),
    );

    expect(created.tenantId).toBe(a.tenantId);
  });

  it("scoped query without a tenant context throws TENANT_CONTEXT_MISSING", async () => {
    await expect(prisma().invite.findMany()).rejects.toMatchObject({
      code: "TENANT_CONTEXT_MISSING",
      statusCode: 500,
    });
  });

  it("findUnique on a scoped model is forbidden — use findFirst or rawPrisma", async () => {
    const a = await seedTenantWithInvite("Alpha");
    await expect(
      runInTenantContext(
        { tenantId: a.tenantId, userId: a.userId, role: "OWNER" },
        () => prisma().invite.findUnique({ where: { id: a.inviteId } }),
      ),
    ).rejects.toMatchObject({ code: "SCOPED_FIND_UNIQUE" });
  });

  it("non-scoped models (User) work without a tenant context (login path)", async () => {
    await seedTenantWithInvite("Alpha");
    // This simulates login: pre-auth, no context; extension must not interfere.
    const anyUser = await prisma().user.findFirst();
    expect(anyUser).not.toBeNull();
  });
});
