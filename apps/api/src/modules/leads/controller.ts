import type { Request, Response } from "express";
import { ok, created } from "../../shared/response.js";
import { paged } from "../../shared/paging.js";
import * as service from "./service.js";

export async function create(req: Request, res: Response): Promise<void> {
  const ctx = req.context!;
  const result = await service.create(ctx, req.body);
  created(res, result);
}

export async function list(req: Request, res: Response): Promise<void> {
  const ctx = req.context!;
  const query = req.query as unknown as Parameters<typeof service.list>[1];
  const { rows, total } = await service.list(ctx, query);
  paged(res, rows, total, { page: query.page, limit: query.limit });
}

export async function getOne(req: Request, res: Response): Promise<void> {
  const ctx = req.context!;
  const result = await service.byId(ctx, req.params.id!);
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
