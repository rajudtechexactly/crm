// Story 9.4 — small Intl.RelativeTimeFormat helper. "2m ago", "1h ago",
// "yesterday", or absolute date for >7 days. Native, no date-fns dep.

const RTF = new Intl.RelativeTimeFormat("en", { numeric: "auto" });
const ABSOLUTE = new Intl.DateTimeFormat("en-IN", {
  day: "2-digit",
  month: "short",
  year: "numeric",
});

const MIN_MS = 60 * 1000;
const HOUR_MS = 60 * MIN_MS;
const DAY_MS = 24 * HOUR_MS;

export function relativeTime(iso: string, now: Date = new Date()): string {
  const t = new Date(iso).getTime();
  const diffMs = t - now.getTime();
  const absMs = Math.abs(diffMs);

  if (absMs < MIN_MS) return "just now";
  if (absMs < HOUR_MS) return RTF.format(Math.round(diffMs / MIN_MS), "minute");
  if (absMs < DAY_MS) return RTF.format(Math.round(diffMs / HOUR_MS), "hour");
  if (absMs < 7 * DAY_MS) return RTF.format(Math.round(diffMs / DAY_MS), "day");
  return ABSOLUTE.format(new Date(iso));
}
