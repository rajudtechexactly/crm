import type { Request, Response } from "express";
import { created, ok } from "../../shared/response.js";
import { runIncludeDeleted, isIncludeDeletedFlag } from "../../shared/softDelete.js";
import { AppError } from "../../shared/errors.js";
import * as service from "./service.js";

function ctx(req: Request) {
  const c = req.context!;
  return { userId: c.userId, tenantId: c.tenantId, role: c.role };
}

function assertIncludeDeletedAllowed(role: string): void {
  if (role !== "OWNER" && role !== "ADMIN") {
    throw new AppError(
      "INCLUDE_DELETED_FORBIDDEN",
      403,
      "Only OWNER and ADMIN can include soft-deleted rows in list / detail queries.",
    );
  }
}

export async function list(req: Request, res: Response): Promise<void> {
  const c = ctx(req);
  const includeDeleted = isIncludeDeletedFlag(req.query.includeDeleted);
  if (includeDeleted) assertIncludeDeletedAllowed(c.role);
  const result = includeDeleted
    ? await runIncludeDeleted(() => service.list(c, req.query as never))
    : await service.list(c, req.query as never);
  ok(res, result.rows, result.meta);
}

export async function create(req: Request, res: Response): Promise<void> {
  const deal = await service.create(ctx(req), req.body);
  created(res, deal);
}

export async function getOne(req: Request, res: Response): Promise<void> {
  const c = ctx(req);
  const includeDeleted = isIncludeDeletedFlag(req.query.includeDeleted);
  if (includeDeleted) assertIncludeDeletedAllowed(c.role);
  const deal = includeDeleted
    ? await runIncludeDeleted(() => service.get(c, req.params.id!))
    : await service.get(c, req.params.id!);
  ok(res, deal);
}

export async function update(req: Request, res: Response): Promise<void> {
  const deal = await service.update(ctx(req), req.params.id!, req.body);
  ok(res, deal);
}

export async function remove(req: Request, res: Response): Promise<void> {
  await service.remove(ctx(req), req.params.id!);
  res.status(204).end();
}

export async function restore(req: Request, res: Response): Promise<void> {
  const deal = await service.restore(ctx(req), req.params.id!);
  ok(res, deal);
}

export async function listStages(req: Request, res: Response): Promise<void> {
  const stages = await service.listStages(ctx(req));
  ok(res, stages);
}

export async function convertToInvoice(
  req: Request,
  res: Response,
): Promise<void> {
  const result = await service.convertToInvoice(ctx(req), req.params.id!);
  created(res, result);
}
