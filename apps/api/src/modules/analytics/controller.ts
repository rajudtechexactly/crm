import type { Request, Response } from "express";
import { ok } from "../../shared/response.js";
import * as service from "./service.js";

export async function getSalesKpis(
  req: Request,
  res: Response,
): Promise<void> {
  const query = req.query as { from?: string; to?: string };
  const dto = await service.getSalesKpis(req.context!, {
    from: query.from,
    to: query.to,
  });
  ok(res, dto);
}
