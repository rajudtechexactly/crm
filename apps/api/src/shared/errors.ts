export type ErrorDetail = { field: string; message: string };

export class AppError extends Error {
  constructor(
    public readonly code: string,
    public readonly statusCode: number,
    message: string,
    public readonly details?: ErrorDetail[],
    /** Opaque error-specific payload — surfaced as `error.meta` in the JSON envelope. */
    public readonly meta?: Record<string, unknown>,
  ) {
    super(message);
    this.name = "AppError";
  }
}

export const Errors = {
  validation: (details: ErrorDetail[]) =>
    new AppError("VALIDATION_ERROR", 400, "Invalid request", details),
  unauthorized: (message = "Unauthorized") =>
    new AppError("UNAUTHORIZED", 401, message),
  forbidden: (message = "Forbidden") => new AppError("FORBIDDEN", 403, message),
  notFound: (message = "Not found") => new AppError("NOT_FOUND", 404, message),
  conflict: (code: string, message: string) =>
    new AppError(code, 409, message),
  gone: (code: string, message: string) => new AppError(code, 410, message),
  internal: (message = "Internal server error") =>
    new AppError("INTERNAL_ERROR", 500, message),
};
