import type { Response } from "express";

export function ok<T>(
  res: Response,
  data: T,
  meta?: { page?: number; total?: number; limit?: number },
  status = 200,
): Response {
  return res.status(status).json({ success: true, data, ...(meta ? { meta } : {}) });
}

export function created<T>(res: Response, data: T): Response {
  return ok(res, data, undefined, 201);
}
