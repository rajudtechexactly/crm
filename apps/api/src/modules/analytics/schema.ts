// Story 14.1 — Zod for analytics query params.

import { z } from "zod";

const yyyymmdd = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, {
  message: "must be YYYY-MM-DD",
});

const MAX_RANGE_DAYS = 365;
const ONE_DAY_MS = 24 * 3600_000;

export const salesKpisQuerySchema = z
  .object({
    from: yyyymmdd.optional(),
    to: yyyymmdd.optional(),
  })
  .superRefine((q, ctx) => {
    if (q.from && q.to) {
      if (q.from > q.to) {
        ctx.addIssue({
          path: ["from"],
          code: "custom",
          message: "from must be on or before to",
        });
        return;
      }
      const fromMs = Date.parse(q.from + "T00:00:00.000Z");
      const toMs = Date.parse(q.to + "T00:00:00.000Z");
      if (!Number.isFinite(fromMs) || !Number.isFinite(toMs)) {
        ctx.addIssue({
          path: ["from"],
          code: "custom",
          message: "invalid date",
        });
        return;
      }
      const days = Math.round((toMs - fromMs) / ONE_DAY_MS) + 1;
      if (days > MAX_RANGE_DAYS) {
        ctx.addIssue({
          path: ["to"],
          code: "custom",
          message: `range cannot exceed ${MAX_RANGE_DAYS} days`,
        });
      }
    }
  });

export type SalesKpisQuery = z.infer<typeof salesKpisQuerySchema>;
