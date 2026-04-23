// Renders a stringified BigInt cents value (the wire format for `valueCents`
// and `weightedValueCents`) as `₹1,23,456.78`. Falls back to the currency
// prefix on environments without Intl.
export function formatCents(cents: string, currency = "INR"): string {
  const v = Number(cents) / 100;
  try {
    return new Intl.NumberFormat("en-IN", {
      style: "currency",
      currency,
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).format(v);
  } catch {
    return `${currency} ${v.toFixed(2)}`;
  }
}
