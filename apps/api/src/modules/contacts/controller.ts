import type { Request, Response } from "express";
import { created, ok } from "../../shared/response.js";
import { runIncludeDeleted, isIncludeDeletedFlag } from "../../shared/softDelete.js";
import { AppError } from "../../shared/errors.js";
import * as service from "./service.js";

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
  const force = (req.query as { force?: boolean }).force === true;
  const result = await service.create(ctx, req.body, { force });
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
  res.status(200).json({
    success: true,
    data: rows,
    meta: { page: query.page, limit: query.limit, total },
  });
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

export async function update(req: Request, res: Response): Promise<void> {
  const result = await service.update(req.context!, req.params.id!, req.body);
  ok(res, result);
}

export async function remove(req: Request, res: Response): Promise<void> {
  await service.remove(req.context!, req.params.id!);
  res.status(204).send();
}

export async function restore(req: Request, res: Response): Promise<void> {
  const result = await service.restore(req.context!, req.params.id!);
  ok(res, result);
}
