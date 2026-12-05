// Numeric limits shared by the schema and the engine. No imports: safe for both layers.

/**
 * Lowest `per` a `convert` modifier may carry (inclusive). `per` is the divisor of
 * `panel[stat] / per`, so a tiny `per` turns one panel point into a huge step count.
 *
 * D6, owner decision 2026-12-05 (UTC+8): `CONVERT_PER_FLOOR = 1e-3`. Inclusive.
 * Schema rejects a `per` below this; the engine treats it as 0 and may warn
 * `convert.per-below-floor`. Evidence and rejected alternatives:
 * docs/decisions.md, section "convert 的 per 下限".
 */
export const CONVERT_PER_FLOOR = 1e-3;

/** True when `per` is a finite number at or above `floor`. NaN, 0 and negatives never pass. */
export function isConvertPerAllowed(per: number, floor: number = CONVERT_PER_FLOOR): boolean {
  return Number.isFinite(per) && per >= floor && per > 0;
}
