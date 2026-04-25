import type { Request, Response } from "express";
import { ok } from "../../shared/response.js";
import * as service from "./service.js";

export async function list(req: Request, res: Response): Promise<void> {
  const query = req.query as unknown as Parameters<typeof service.list>[1];
  const rows = await service.list(req.context!, query);
  ok(res, rows);
}

export async function unreadCount(req: Request, res: Response): Promise<void> {
  const result = await service.unreadCount(req.context!);
  ok(res, result);
}

export async function markRead(req: Request, res: Response): Promise<void> {
  const row = await service.markRead(req.context!, req.params.id!);
  ok(res, row);
}

export async function markAllRead(req: Request, res: Response): Promise<void> {
  const result = await service.markAllRead(req.context!);
  ok(res, result);
}
