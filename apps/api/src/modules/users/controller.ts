import type { Request, Response } from "express";
import type { Role } from "@crm/shared-types";
import { created, ok } from "../../shared/response.js";
import * as service from "./service.js";

export async function invite(req: Request, res: Response): Promise<void> {
  const ctx = req.context!;
  const result = await service.invite(
    { userId: ctx.userId, tenantId: ctx.tenantId, role: ctx.role as Role },
    req.body,
  );
  created(res, result);
}

export async function list(req: Request, res: Response): Promise<void> {
  const ctx = req.context!;
  // Story 15.1 — `?includeDeleted=1` shows soft-deleted members. Service
  // ignores the flag for non-ADMIN callers.
  const includeDeleted = req.query.includeDeleted === "1" ||
    req.query.includeDeleted === "true";
  const result = await service.listMembers(
    { userId: ctx.userId, tenantId: ctx.tenantId, role: ctx.role as Role },
    { includeDeleted },
  );
  ok(res, result);
}

export async function updateMe(req: Request, res: Response): Promise<void> {
  const ctx = req.context!;
  const result = await service.updateProfile(
    { userId: ctx.userId, tenantId: ctx.tenantId, role: ctx.role as Role },
    req.body,
  );
  ok(res, result);
}

// Story 15.1 — admin edits another member.
export async function updateMember(req: Request, res: Response): Promise<void> {
  const ctx = req.context!;
  const result = await service.updateMember(
    { userId: ctx.userId, tenantId: ctx.tenantId, role: ctx.role as Role },
    req.params.id!,
    req.body,
  );
  ok(res, result);
}

// Story 15.1 — soft-delete a teammate.
export async function softDeleteMember(
  req: Request,
  res: Response,
): Promise<void> {
  const ctx = req.context!;
  await service.softDeleteMember(
    { userId: ctx.userId, tenantId: ctx.tenantId, role: ctx.role as Role },
    req.params.id!,
  );
  res.status(204).send();
}

// Story 15.1 — restore a soft-deleted teammate.
export async function restoreMember(
  req: Request,
  res: Response,
): Promise<void> {
  const ctx = req.context!;
  const result = await service.restoreMember(
    { userId: ctx.userId, tenantId: ctx.tenantId, role: ctx.role as Role },
    req.params.id!,
  );
  ok(res, result);
}
