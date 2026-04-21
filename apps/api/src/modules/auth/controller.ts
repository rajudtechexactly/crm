import type { Request, Response } from "express";
import { created, ok } from "../../shared/response.js";
import * as service from "./service.js";

export async function signup(req: Request, res: Response): Promise<void> {
  const result = await service.signup(req.body);
  created(res, result);
}

export async function verify(req: Request, res: Response): Promise<void> {
  const token = String(req.query.token ?? "");
  await service.verifyEmail(token);
  ok(res, { verified: true });
}

export async function login(req: Request, res: Response): Promise<void> {
  const result = await service.login(req.body);
  ok(res, result);
}

export async function forgotPassword(req: Request, res: Response): Promise<void> {
  await service.requestPasswordReset(req.body);
  res.status(204).end();
}

export async function resetPassword(req: Request, res: Response): Promise<void> {
  await service.resetPassword(req.body);
  ok(res, { reset: true });
}

export async function me(req: Request, res: Response): Promise<void> {
  const userId = req.context!.userId;
  const user = await service.getCurrentUser(userId);
  ok(res, { user });
}

export async function inviteInfo(req: Request, res: Response): Promise<void> {
  const token = String(req.query.token ?? "");
  const info = await service.getInviteInfo(token);
  ok(res, info);
}

export async function acceptInvite(req: Request, res: Response): Promise<void> {
  const result = await service.acceptInvite(req.body);
  ok(res, result);
}
