import type { ErrorRequestHandler } from "express";
import { ZodError } from "zod";
import { AppError } from "../errors.js";
import { logger } from "../logger.js";
import { config } from "../config.js";

type BodyParserError = Error & { type?: string; status?: number };

export const errorHandler: ErrorRequestHandler = (err, req, res, _next) => {
  const requestId = req.requestId;

  if (err instanceof AppError) {
    return res.status(err.statusCode).json({
      success: false,
      error: {
        code: err.code,
        message: err.message,
        ...(err.details ? { details: err.details } : {}),
        ...(err.meta ? { meta: err.meta } : {}),
        ...(requestId ? { requestId } : {}),
      },
    });
  }

  if (err instanceof ZodError) {
    return res.status(400).json({
      success: false,
      error: {
        code: "VALIDATION_ERROR",
        message: "Invalid request",
        details: err.issues.map((i) => ({
          field: i.path.join(".") || "(root)",
          message: i.message,
        })),
        ...(requestId ? { requestId } : {}),
      },
    });
  }

  // Express body-parser surfaces malformed JSON as a SyntaxError tagged with
  // `type: 'entity.parse.failed'`. Render it as 400 INVALID_JSON so callers
  // can distinguish "your body was unparseable" from "your body was wrong".
  const bp = err as BodyParserError;
  if (bp && bp.type === "entity.parse.failed") {
    return res.status(400).json({
      success: false,
      error: {
        code: "INVALID_JSON",
        message: "Request body is not valid JSON",
        ...(requestId ? { requestId } : {}),
      },
    });
  }

  logger.error({ err, path: req.path, requestId }, "Unhandled error");

  const isProd = config.env === "production";
  return res.status(500).json({
    success: false,
    error: {
      code: "INTERNAL_ERROR",
      message: isProd ? "Internal server error" : (err as Error).message,
      ...(requestId ? { requestId } : {}),
    },
  });
};
