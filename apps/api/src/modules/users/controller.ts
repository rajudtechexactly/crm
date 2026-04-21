import type { Request, Response } from "express";
import type { Role } from "@crm/shared-types";
import { created } from "../../shared/response.js";
import * as service from "./service.js";

export async function invite(req: Request, res: Response): Promise<void> {
  const ctx = req.context!;
  const result = await service.invite(
    { userId: ctx.userId, tenantId: ctx.tenantId, role: ctx.role as Role },
    req.body,
  );
  created(res, result);
}
