import type { RequestHandler } from "express";
import type { ZodTypeAny, infer as ZodInfer } from "zod";

type Source = "body" | "query" | "params";

export function validate<S extends ZodTypeAny>(
  schema: S,
  source: Source = "body",
): RequestHandler {
  return (req, _res, next) => {
    const parsed = schema.safeParse(req[source]);
    if (!parsed.success) {
      next(parsed.error);
      return;
    }
    (req as unknown as Record<Source, ZodInfer<S>>)[source] = parsed.data;
    next();
  };
}
