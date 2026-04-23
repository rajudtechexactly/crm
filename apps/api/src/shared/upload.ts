import multer, { MulterError, type FileFilterCallback } from "multer";
import type { Request } from "express";
import { AppError } from "./errors.js";

// ─── Logo upload (Story 2.4 / Cloudinary) ────────────────────────────────

export const ALLOWED_LOGO_MIME = ["image/png", "image/jpeg", "image/webp"] as const;
export const MAX_LOGO_BYTES = 2 * 1024 * 1024;

// Memory storage — multer parses the upload into `req.file.buffer`. The
// tenants service then hands that buffer to FileStorage (Cloudinary in
// dev/prod, in-memory mock in tests). No more local disk writes.
const memoryStorage = multer.memoryStorage();

function logoFileFilter(
  _req: Request,
  file: Express.Multer.File,
  cb: FileFilterCallback,
): void {
  if (!ALLOWED_LOGO_MIME.includes(file.mimetype as (typeof ALLOWED_LOGO_MIME)[number])) {
    cb(new AppError("LOGO_BAD_MIME", 422, "Logo must be a PNG, JPG, or WebP image"));
    return;
  }
  cb(null, true);
}

export const logoUpload = multer({
  storage: memoryStorage,
  limits: { fileSize: MAX_LOGO_BYTES, files: 1 },
  fileFilter: logoFileFilter,
});

export function mapMulterError(err: unknown): AppError {
  if (err instanceof AppError) return err;
  if (err instanceof MulterError) {
    if (err.code === "LIMIT_FILE_SIZE") {
      return new AppError(
        "LOGO_TOO_LARGE",
        422,
        `Logo must be ${MAX_LOGO_BYTES / 1024 / 1024} MB or smaller`,
      );
    }
    return new AppError("LOGO_UPLOAD_FAILED", 422, err.message);
  }
  if (err instanceof Error) {
    return new AppError("LOGO_UPLOAD_FAILED", 500, err.message);
  }
  return new AppError("LOGO_UPLOAD_FAILED", 500, "Logo upload failed");
}

// ─── CSV upload (Story 3.6 — bulk lead import) ───────────────────────────

// Excel exports of CSV often arrive with `application/vnd.ms-excel` on
// Windows; some browsers send `application/octet-stream` for `.csv`. We
// accept the common variants — content is sniffed by csv-parse anyway.
export const ALLOWED_CSV_MIME = [
  "text/csv",
  "text/plain",
  "application/csv",
  "application/vnd.ms-excel",
  "application/octet-stream",
] as const;
export const MAX_CSV_BYTES = 1 * 1024 * 1024;
export const MAX_CSV_ROWS = 1000;

function csvFileFilter(
  _req: Request,
  file: Express.Multer.File,
  cb: FileFilterCallback,
): void {
  if (!ALLOWED_CSV_MIME.includes(file.mimetype as (typeof ALLOWED_CSV_MIME)[number])) {
    cb(new AppError("CSV_BAD_MIME", 422, "Upload must be a .csv file"));
    return;
  }
  cb(null, true);
}

export const csvUpload = multer({
  storage: memoryStorage,
  limits: { fileSize: MAX_CSV_BYTES, files: 1 },
  fileFilter: csvFileFilter,
});

export function mapCsvMulterError(err: unknown): AppError {
  if (err instanceof AppError) return err;
  if (err instanceof MulterError) {
    if (err.code === "LIMIT_FILE_SIZE") {
      return new AppError(
        "CSV_TOO_LARGE",
        422,
        `CSV must be ${MAX_CSV_BYTES / 1024 / 1024} MB or smaller`,
      );
    }
    return new AppError("CSV_UPLOAD_FAILED", 422, err.message);
  }
  if (err instanceof Error) {
    return new AppError("CSV_UPLOAD_FAILED", 500, err.message);
  }
  return new AppError("CSV_UPLOAD_FAILED", 500, "CSV upload failed");
}
