import type { Request, Response } from "express";
import { ok } from "../../../shared/response.js";
import * as service from "./service.js";

export async function list(req: Request, res: Response): Promise<void> {
  const result = await service.listTenants(req.query as never);
  ok(res, result);
}

export async function detail(req: Request, res: Response): Promise<void> {
  const tenant = await service.getTenantDetail(req.params.id!);
  ok(res, tenant);
}

export async function suspend(req: Request, res: Response): Promise<void> {
  const tenant = await service.suspendTenant(req.params.id!);
  ok(res, tenant);
}

export async function reactivate(req: Request, res: Response): Promise<void> {
  const tenant = await service.reactivateTenant(req.params.id!);
  ok(res, tenant);
}
