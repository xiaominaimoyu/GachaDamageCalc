// Numeric limits shared by the schema and the engine. No imports: safe for both layers.

/**
 * Lowest `per` a `convert` modifier may carry (inclusive). `per` is the divisor of
 * `panel[stat] / per`, so a tiny `per` turns one panel point into a huge step count.
 *
 * PLACEHOLDER, 待用户 D6 拍板. This is NOT a chosen floor. `Number.MIN_VALUE` keeps today's
 * rule (any `per > 0` is accepted) and rejects nothing that was accepted before.
 * Candidates and evidence: docs/decisions.md, section "convert 的 per 下限". Change only this
 * line, and the tests that read it, once the user picks a value.
 */
export const CONVERT_PER_FLOOR = Number.MIN_VALUE;

/** True when `per` is a finite number at or above `floor`. NaN, 0 and negatives never pass. */
export function isConvertPerAllowed(per: number, floor: number = CONVERT_PER_FLOOR): boolean {
  return Number.isFinite(per) && per >= floor && per > 0;
}
