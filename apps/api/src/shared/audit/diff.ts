// Story 10.1 — pure diff helper. Compares the same field on `before` and
// `after`, returns only entries that changed. JSON-safe values: BigInts are
// stringified, Dates ISO-formatted, nested objects/arrays recursed. Used by
// the invoice update producer to write `audit_log.diff`.

export type Diff = Record<string, { from: unknown; to: unknown }>;

/**
 * Make a value safe to put in JSONB. Postgres JSON doesn't support BigInt
 * natively; Date should also be ISO so the diff renders predictably in the
 * audit-log UI. Recurses into objects and arrays.
 */
export function jsonSafe(value: unknown): unknown {
  if (value === null || value === undefined) return value;
  if (typeof value === "bigint") return value.toString();
  if (value instanceof Date) return value.toISOString();
  if (Array.isArray(value)) return value.map(jsonSafe);
  if (typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      out[k] = jsonSafe(v);
    }
    return out;
  }
  return value;
}

function deepEqual(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (a === null || b === null) return false;
  if (typeof a !== typeof b) return false;
  // BigInt and primitive numbers — compare via string form so 1n === '1'.
  if (typeof a === "bigint" || typeof b === "bigint") {
    return String(a) === String(b);
  }
  if (a instanceof Date || b instanceof Date) {
    const aIso = a instanceof Date ? a.toISOString() : (a as unknown);
    const bIso = b instanceof Date ? b.toISOString() : (b as unknown);
    return aIso === bIso;
  }
  if (Array.isArray(a) && Array.isArray(b)) {
    if (a.length !== b.length) return false;
    return a.every((v, i) => deepEqual(v, b[i]));
  }
  if (typeof a === "object" && typeof b === "object") {
    const aKeys = Object.keys(a as Record<string, unknown>).sort();
    const bKeys = Object.keys(b as Record<string, unknown>).sort();
    if (aKeys.length !== bKeys.length) return false;
    if (!aKeys.every((k, i) => k === bKeys[i])) return false;
    return aKeys.every((k) =>
      deepEqual(
        (a as Record<string, unknown>)[k],
        (b as Record<string, unknown>)[k],
      ),
    );
  }
  return false;
}

export function computeDiff(
  before: Record<string, unknown>,
  after: Record<string, unknown>,
  fields: readonly string[],
): Diff {
  const diff: Diff = {};
  for (const f of fields) {
    const b = before[f];
    const a = after[f];
    if (!deepEqual(b, a)) {
      diff[f] = { from: jsonSafe(b), to: jsonSafe(a) };
    }
  }
  return diff;
}
