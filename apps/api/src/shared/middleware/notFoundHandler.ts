import type { RequestHandler } from "express";

// Tail-mounted (just before errorHandler). Anything that didn't match a router
// lands here as a JSON envelope instead of Express's default HTML 404.
export const notFoundHandler: RequestHandler = (_req, res) => {
  res.status(404).json({
    success: false,
    error: { code: "NOT_FOUND", message: "Route not found" },
  });
};
