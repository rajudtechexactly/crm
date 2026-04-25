import type { Request, Response } from "express";
import { ok } from "../../shared/response.js";
import * as service from "./service.js";
import type { NotificationEventKey } from "../../shared/notifications/events.js";

export async function get(req: Request, res: Response): Promise<void> {
  const result = await service.getEffective(req.context!);
  ok(res, result);
}

export async function update(req: Request, res: Response): Promise<void> {
  // eventType is validated against the registry by the route schema, so the
  // narrow cast here is safe.
  const eventType = req.params.eventType as NotificationEventKey;
  const row = await service.upsert(req.context!, eventType, req.body);
  ok(res, row);
}
