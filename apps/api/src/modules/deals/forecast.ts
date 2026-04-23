// Pure weighted-forecast helper — kept tiny + side-effect-free so list-mappers
// and any future analytics endpoint can share the same math without coupling.
//
// `probability` is an integer 0–100 (stored on DealStage). The product is
// computed in BigInt so even 10^18 paise / probability=99 stays exact;
// integer division by 100n rounds toward zero (no fractional paise on the
// wire — matches the cents convention).
export function weight(valueCents: bigint, probability: number): bigint {
  if (!Number.isInteger(probability) || probability < 0 || probability > 100) {
    throw new Error(`Invalid probability ${probability}: must be int 0..100`);
  }
  return (valueCents * BigInt(probability)) / 100n;
}
