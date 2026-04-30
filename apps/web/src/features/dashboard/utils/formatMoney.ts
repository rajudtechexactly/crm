// Story 14.1 — money formatter for KPI cards. The wire shape is BigInt as
// string (cents/paise); we divide by 100 for display. en-IN locale gives
// the lakh / crore grouping (1,00,000) that Indian users expect, and the
// `currency` style prepends the right symbol per ISO code.

export function formatMoneyCents(
  cents: string | number | bigint,
  currency = "INR",
): string {
  const asBig = typeof cents === "bigint" ? cents : BigInt(cents);
  // Number() loses precision past 2^53; for our scales (< ₹90 quadrillion)
  // it's safe. We document the trade-off and revisit if any tenant ever
  // crosses 1e15 paise.
  const rupees = Number(asBig) / 100;
  return rupees.toLocaleString("en-IN", {
    style: "currency",
    currency,
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  });
}
