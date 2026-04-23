import type { TaxType } from "@crm/shared-types";

/**
 * Determine the GST split based on the place-of-supply rule.
 *
 * - Equal state codes → INTRA_STATE (CGST + SGST split 50/50)
 * - Different state codes → INTER_STATE (full IGST)
 * - **Customer state missing → INTRA_STATE** (defaults to tenant state — the
 *   legal interpretation for B2C / unregistered customers; AC3 of Story 4.2).
 */
export function pickTaxType(args: {
  tenantStateCode: string;
  customerStateCode: string | null;
}): TaxType {
  if (!args.customerStateCode) return "INTRA_STATE";
  return args.customerStateCode === args.tenantStateCode
    ? "INTRA_STATE"
    : "INTER_STATE";
}

/**
 * Split a per-line tax amount into the CGST/SGST/IGST trio.
 *
 * INTRA_STATE: CGST + SGST = lineTax. The 1-paisa rounding bias goes to CGST
 * (industry-standard convention), so for an odd `lineTax` we ship `cgst > sgst`
 * and `cgst + sgst === lineTax` exactly.
 *
 * INTER_STATE: full IGST.
 */
export function splitLineTax(
  lineTaxCents: bigint,
  taxType: TaxType,
): { cgst: bigint; sgst: bigint; igst: bigint } {
  if (taxType === "INTER_STATE") {
    return { cgst: 0n, sgst: 0n, igst: lineTaxCents };
  }
  // INTRA_STATE — split half-and-half, extra paisa to CGST.
  const cgst = (lineTaxCents + 1n) / 2n;
  const sgst = lineTaxCents - cgst;
  return { cgst, sgst, igst: 0n };
}
