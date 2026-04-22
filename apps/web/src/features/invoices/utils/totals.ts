import type { InvoiceLineInput } from "@crm/shared-types";

/**
 * Mirror of the server's totals helper for live FE preview while editing.
 * Server stays authoritative — this is just to avoid the user staring at a
 * stale totals card between keystrokes.
 *
 * Uses BigInt to match the server's rounding exactly. Returns numbers (not
 * BigInt) for ergonomic React rendering.
 */
type Totals = {
  lines: Array<{
    lineSubtotalCents: number;
    lineTaxCents: number;
    lineTotalCents: number;
  }>;
  subtotalCents: number;
  taxCents: number;
  totalCents: number;
};

function quantityToMilli(qStr: string): bigint {
  if (!/^\d+(\.\d{1,3})?$/.test(qStr)) return 0n;
  const [intPart, fracPart = ""] = qStr.split(".");
  const padded = (fracPart + "000").slice(0, 3);
  return BigInt(intPart!) * 1000n + BigInt(padded);
}

function rateToBp100(rate: number | string): bigint {
  const s = typeof rate === "number" ? rate.toString() : rate;
  if (!/^\d+(\.\d{1,2})?$/.test(s)) return 0n;
  const [intPart, fracPart = ""] = s.split(".");
  const padded = (fracPart + "0000").slice(0, 4);
  return BigInt(intPart!) * 10_000n + BigInt(padded);
}

export function previewTotals(lines: InvoiceLineInput[]): Totals {
  const out: Totals = {
    lines: [],
    subtotalCents: 0,
    taxCents: 0,
    totalCents: 0,
  };
  let subtotal = 0n;
  let tax = 0n;
  for (const l of lines) {
    const qtyMilli = quantityToMilli(l.quantity ?? "0");
    const unit = BigInt(Number.isFinite(l.unitPriceCents) ? Math.max(0, Math.trunc(l.unitPriceCents)) : 0);
    const lineSubBig = (qtyMilli * unit + 500n) / 1000n;
    const rateBp100 = rateToBp100(l.taxRatePercent ?? 0);
    const lineTaxBig = (lineSubBig * rateBp100 + 500_000n) / 1_000_000n;
    const lineTotalBig = lineSubBig + lineTaxBig;
    out.lines.push({
      lineSubtotalCents: Number(lineSubBig),
      lineTaxCents: Number(lineTaxBig),
      lineTotalCents: Number(lineTotalBig),
    });
    subtotal += lineSubBig;
    tax += lineTaxBig;
  }
  out.subtotalCents = Number(subtotal);
  out.taxCents = Number(tax);
  out.totalCents = Number(subtotal + tax);
  return out;
}

/** Renders a paise/cents integer as `₹1,234.56`. */
export function formatRupees(cents: number, currency = "INR"): string {
  const value = cents / 100;
  try {
    return new Intl.NumberFormat("en-IN", {
      style: "currency",
      currency,
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).format(value);
  } catch {
    return `${currency} ${value.toFixed(2)}`;
  }
}
