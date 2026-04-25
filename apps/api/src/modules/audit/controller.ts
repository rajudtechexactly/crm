import type { Request, Response } from "express";
import { ok } from "../../shared/response.js";
import { paged } from "../../shared/paging.js";
import * as service from "./service.js";

export async function list(req: Request, res: Response): Promise<void> {
  const query = req.query as unknown as Parameters<typeof service.list>[1];
  const { rows, total } = await service.list(req.context!, query);
  paged(res, rows, total, { page: query.page, limit: query.limit });
}

export async function actors(req: Request, res: Response): Promise<void> {
  const result = await service.actors(req.context!);
  ok(res, result);
}
