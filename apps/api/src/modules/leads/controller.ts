import type { Request, Response } from "express";
import { ok, created } from "../../shared/response.js";
import { paged } from "../../shared/paging.js";
import { runIncludeDeleted, isIncludeDeletedFlag } from "../../shared/softDelete.js";
import { AppError } from "../../shared/errors.js";
import * as service from "./service.js";

/// Story 10.2 — controller-level guard for `?includeDeleted=true`. Restricting
/// the flag to ADMIN+ here keeps the silent-ignore alternative away from
/// MEMBERs (silent-ignore would leak the existence of trash via mismatched
/// counts between roles).
function assertIncludeDeletedAllowed(role: string): void {
  if (role !== "OWNER" && role !== "ADMIN") {
    throw new AppError(
      "INCLUDE_DELETED_FORBIDDEN",
      403,
      "Only OWNER and ADMIN can include soft-deleted rows in list / detail queries.",
    );
  }
}

export async function create(req: Request, res: Response): Promise<void> {
  const ctx = req.context!;
  const result = await service.create(ctx, req.body);
  created(res, result);
}

export async function list(req: Request, res: Response): Promise<void> {
  const ctx = req.context!;
  const query = req.query as unknown as Parameters<typeof service.list>[1];
  const includeDeleted = isIncludeDeletedFlag(req.query.includeDeleted);
  if (includeDeleted) assertIncludeDeletedAllowed(ctx.role);
  const { rows, total } = includeDeleted
    ? await runIncludeDeleted(() => service.list(ctx, query))
    : await service.list(ctx, query);
  paged(res, rows, total, { page: query.page, limit: query.limit });
}

export async function getOne(req: Request, res: Response): Promise<void> {
  const ctx = req.context!;
  const includeDeleted = isIncludeDeletedFlag(req.query.includeDeleted);
  if (includeDeleted) assertIncludeDeletedAllowed(ctx.role);
  const result = includeDeleted
    ? await runIncludeDeleted(() => service.byId(ctx, req.params.id!))
    : await service.byId(ctx, req.params.id!);
  ok(res, result);
}

export async function restore(req: Request, res: Response): Promise<void> {
  const ctx = req.context!;
  const result = await service.restore(ctx, req.params.id!);
  ok(res, result);
}

export async function update(req: Request, res: Response): Promise<void> {
  const ctx = req.context!;
  const result = await service.update(ctx, req.params.id!, req.body);
  ok(res, result);
}

export async function remove(req: Request, res: Response): Promise<void> {
  const ctx = req.context!;
  await service.remove(ctx, req.params.id!);
  res.status(204).send();
}

export async function assign(req: Request, res: Response): Promise<void> {
  const ctx = req.context!;
  const result = await service.assign(ctx, req.params.id!, req.body);
  ok(res, result);
}

export async function convert(req: Request, res: Response): Promise<void> {
  const ctx = req.context!;
  const result = await service.convert(ctx, req.params.id!);
  ok(res, result);
}
