import type { NextFunction, Request, Response } from "express";
import { AppError } from "../../shared/errors.js";
import { ok } from "../../shared/response.js";
import { logoUpload, mapMulterError } from "../../shared/upload.js";
import * as service from "./service.js";

export async function get(req: Request, res: Response): Promise<void> {
  const ctx = req.context!;
  const result = await service.getSettings(ctx);
  ok(res, result);
}

export async function update(req: Request, res: Response): Promise<void> {
  const ctx = req.context!;
  const result = await service.updateSettings(ctx, req.body);
  ok(res, result);
}

export function uploadLogo(req: Request, res: Response, next: NextFunction): void {
  logoUpload.single("logo")(req, res, async (err: unknown) => {
    if (err) {
      next(mapMulterError(err));
      return;
    }
    if (!req.file) {
      next(new AppError("LOGO_MISSING", 422, "logo file is required"));
      return;
    }
    try {
      const result = await service.setLogo(req.context!, req.file);
      ok(res, result);
    } catch (e) {
      next(e);
    }
  });
}

export async function deleteLogo(req: Request, res: Response): Promise<void> {
  const ctx = req.context!;
  const result = await service.deleteLogo(ctx);
  ok(res, result);
}
