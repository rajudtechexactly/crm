import type { NextFunction, Request, Response } from "express";
import { AppError } from "../../../shared/errors.js";
import { ok } from "../../../shared/response.js";
import { runInTenantContext } from "../../../shared/tenantContext.js";
import { csvUpload, mapCsvMulterError } from "../../../shared/upload.js";
import * as service from "./service.js";

export function importLeads(
  req: Request,
  res: Response,
  next: NextFunction,
): void {
  // Snapshot the request context BEFORE handing off to multer. Multer's
  // stream-based parsing breaks the AsyncLocalStorage chain, so the
  // tenant-scope Prisma extension would otherwise see no context inside the
  // callback and reject every query as TENANT_CONTEXT_MISSING.
  const ctx = req.context!;

  csvUpload.single("file")(req, res, (err: unknown) => {
    if (err) {
      next(mapCsvMulterError(err));
      return;
    }
    if (!req.file) {
      next(new AppError("CSV_MISSING", 422, "csv file is required"));
      return;
    }

    runInTenantContext(
      { userId: ctx.userId, tenantId: ctx.tenantId, role: ctx.role },
      async () => {
        try {
          const result = await service.importCsv(ctx, req.file!.buffer);
          ok(res, result);
        } catch (e) {
          next(e);
        }
      },
    );
  });
}
