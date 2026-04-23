import type { InvoiceLineInput, TaxType } from "@crm/shared-types";
import { splitLineTax } from "./gst.js";

/**
 * Pure helper. Computes per-line and grand totals from validated line input,
 * including the GST split (Story 4.2).
 *
 * Money math is **all in BigInt cents** to avoid float drift. `quantity` is a
 * Decimal-as-string from the API contract (e.g. "1.5"); we widen it to
 * thousandths of a unit to keep partial-unit invoices (e.g. 1.5 hours)
 * round-tripping cleanly with the DB column `Decimal(12,3)`.
 *
 *   lineSubtotalCents = round( quantityMilli * unitPriceCents / 1000 )
 *   lineTaxCents      = round( lineSubtotalCents * taxRatePercent * 10000 / 1_000_000 )
 *   {cgst,sgst,igst}  = splitLineTax(lineTaxCents, taxType)
 *
 * The tax-rate trick: taxRatePercent is up to 2 decimals (Decimal(5,2)), so
 * we widen by 100 (→ basis-points * 100) and divide back at the end.
 */

export type ComputedLine = {
  position: number;
  description: string;
  quantity: string; // pass-through string, persisted as Decimal(12,3)
  unitPriceCents: bigint;
  taxRatePercent: string; // pass-through string, persisted as Decimal(5,2)
  lineSubtotalCents: bigint;
  lineTaxCents: bigint;
  lineCgstCents: bigint;
  lineSgstCents: bigint;
  lineIgstCents: bigint;
  lineTotalCents: bigint;
};

export type ComputedInvoice = {
  lines: ComputedLine[];
  subtotalCents: bigint;
  taxCents: bigint;
  cgstCents: bigint;
  sgstCents: bigint;
  igstCents: bigint;
  totalCents: bigint;
};

function quantityToMilli(qStr: string): bigint {
  // qStr matches /^\d+(\.\d{1,3})?$/ per the Zod schema.
  const [intPart, fracPart = ""] = qStr.split(".");
  const padded = (fracPart + "000").slice(0, 3);
  return BigInt(intPart!) * 1000n + BigInt(padded);
}

function rateToBasisPointsx100(rateStr: string | number): bigint {
  // Up to 2 decimals → multiply by 10_000 to get an integer (e.g. 18.5 → 185_000).
  const s = typeof rateStr === "number" ? rateStr.toString() : rateStr;
  const [intPart, fracPart = ""] = s.split(".");
  const padded = (fracPart + "0000").slice(0, 4);
  return BigInt(intPart!) * 10_000n + BigInt(padded);
}

export function computeTotals(
  lines: InvoiceLineInput[],
  taxType: TaxType,
): ComputedInvoice {
  const computed: ComputedLine[] = lines.map((l, i) => {
    const qtyMilli = quantityToMilli(l.quantity);
    const unit = BigInt(l.unitPriceCents);
    // Subtotal: round (qtyMilli * unit / 1000) to nearest cent.
    const subtotalNum = qtyMilli * unit;
    const lineSubtotalCents = (subtotalNum + 500n) / 1000n;
    // Tax: lineSubtotal * rateBpx100 / 1_000_000 (rounded).
    const rateBpx100 = rateToBasisPointsx100(l.taxRatePercent);
    const taxNum = lineSubtotalCents * rateBpx100;
    const lineTaxCents = (taxNum + 500_000n) / 1_000_000n;
    const split = splitLineTax(lineTaxCents, taxType);
    const lineTotalCents = lineSubtotalCents + lineTaxCents;
    return {
      position: i + 1,
      description: l.description,
      quantity: l.quantity,
      unitPriceCents: unit,
      taxRatePercent:
        typeof l.taxRatePercent === "number"
          ? l.taxRatePercent.toString()
          : l.taxRatePercent,
      lineSubtotalCents,
      lineTaxCents,
      lineCgstCents: split.cgst,
      lineSgstCents: split.sgst,
      lineIgstCents: split.igst,
      lineTotalCents,
    };
  });

  const subtotalCents = computed.reduce((a, c) => a + c.lineSubtotalCents, 0n);
  const taxCents = computed.reduce((a, c) => a + c.lineTaxCents, 0n);
  const cgstCents = computed.reduce((a, c) => a + c.lineCgstCents, 0n);
  const sgstCents = computed.reduce((a, c) => a + c.lineSgstCents, 0n);
  const igstCents = computed.reduce((a, c) => a + c.lineIgstCents, 0n);
  const totalCents = subtotalCents + taxCents;

  return {
    lines: computed,
    subtotalCents,
    taxCents,
    cgstCents,
    sgstCents,
    igstCents,
    totalCents,
  };
}
