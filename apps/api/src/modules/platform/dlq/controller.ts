import type { Request, Response } from "express";
import { ok } from "../../../shared/response.js";
import { listDlqMessages } from "./service.js";

export async function list(req: Request, res: Response): Promise<void> {
  const limit = Math.min(200, Math.max(1, Number(req.query.limit ?? 50) || 50));
  const messages = await listDlqMessages(limit);
  ok(res, { messages, total: messages.length });
}
