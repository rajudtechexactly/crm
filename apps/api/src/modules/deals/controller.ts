import type { Request, Response } from "express";
import { created, ok } from "../../shared/response.js";
import * as service from "./service.js";

function ctx(req: Request) {
  const c = req.context!;
  return { userId: c.userId, tenantId: c.tenantId, role: c.role };
}

export async function list(req: Request, res: Response): Promise<void> {
  const result = await service.list(ctx(req), req.query as never);
  ok(res, result.rows, result.meta);
}

export async function create(req: Request, res: Response): Promise<void> {
  const deal = await service.create(ctx(req), req.body);
  created(res, deal);
}

export async function getOne(req: Request, res: Response): Promise<void> {
  const deal = await service.get(ctx(req), req.params.id!);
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
