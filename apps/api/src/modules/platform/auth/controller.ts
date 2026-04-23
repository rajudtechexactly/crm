import type { Request, Response } from "express";
import { ok } from "../../../shared/response.js";
import * as service from "./service.js";

export async function login(req: Request, res: Response): Promise<void> {
  const result = await service.login(req.body);
  ok(res, result);
}

export async function me(req: Request, res: Response): Promise<void> {
  const adminId = req.platformAdmin!.id;
  const admin = await service.getCurrentAdmin(adminId);
  ok(res, { admin });
}
