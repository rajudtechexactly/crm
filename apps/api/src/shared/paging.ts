import type { Response } from "express";
import type { PageMeta } from "@crm/shared-types";

export function parsePaging(query: { page: number; limit: number }): {
  skip: number;
  take: number;
} {
  return {
    skip: (query.page - 1) * query.limit,
    take: query.limit,
  };
}

export function paged<T>(
  res: Response,
  rows: T[],
  total: number,
  query: { page: number; limit: number },
): Response {
  const meta: PageMeta = { page: query.page, limit: query.limit, total };
  return res.status(200).json({ success: true, data: rows, meta });
}
