import type { Request, Response } from "express";
import { ok, created } from "../../../shared/response.js";
import * as service from "./service.js";

function leadId(req: Request): string {
  return req.params.leadId!;
}

export async function list(req: Request, res: Response): Promise<void> {
  const ctx = req.context!;
  const query = req.query as unknown as Parameters<typeof service.list>[2];
  const result = await service.list(ctx, leadId(req), query);
  ok(res, result);
}

export async function create(req: Request, res: Response): Promise<void> {
  const ctx = req.context!;
  const result = await service.create(ctx, leadId(req), req.body);
  created(res, result);
}

export async function softDelete(req: Request, res: Response): Promise<void> {
  const ctx = req.context!;
  const result = await service.softDelete(ctx, leadId(req), req.params.activityId!);
  ok(res, result);
}
