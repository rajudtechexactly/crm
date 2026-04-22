import multer, { MulterError, type FileFilterCallback } from "multer";
import type { Request } from "express";
import { AppError } from "./errors.js";

export const ALLOWED_LOGO_MIME = ["image/png", "image/jpeg", "image/webp"] as const;
export const MAX_LOGO_BYTES = 2 * 1024 * 1024;

// Memory storage — multer parses the upload into `req.file.buffer`. The
// tenants service then hands that buffer to FileStorage (Cloudinary in
// dev/prod, in-memory mock in tests). No more local disk writes.
const storage = multer.memoryStorage();

function fileFilter(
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
  storage,
  limits: { fileSize: MAX_LOGO_BYTES, files: 1 },
  fileFilter,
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
