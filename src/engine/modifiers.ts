import type { Modifier } from '../schema/types';
import { CONVERT_PER_FLOOR, isConvertPerAllowed } from '../schema/limits';

/** Effective stack count of a modifier (1 when it has no stacks). */
export function stackCount(m: Modifier): number {
  if (!m.stacks) return 1;
  const n = Math.floor(m.stacks.default);
  return Math.min(Math.max(n, 0), Math.max(m.stacks.max, 0));
}

/**
 * Value of an additive modifier after stacking (value x stacks).
 * For `mul` modifiers see `mulFactor`.
 */
export function addValue(m: Modifier): number {
  return m.value * stackCount(m);
}

/** Factor of a multiplicative modifier after stacking (value ^ stacks). */
export function mulFactor(m: Modifier): number {
  return Math.pow(m.value, stackCount(m));
}

/**
 * Whole steps of `stat / per`, times `gain`, never above `cap`.
 * A `per` below the floor (see CONVERT_PER_FLOOR) or a non-finite input contributes 0.
 * Negative source stats count as 0. `floor` is a parameter only so tests can vary it.
 */
export function cappedConvert(
  stat: number,
  per: number,
  gain: number,
  cap: number,
  floor: number = CONVERT_PER_FLOOR,
): number {
  if (!isConvertPerAllowed(per, floor) || !Number.isFinite(stat) || !Number.isFinite(gain) || !Number.isFinite(cap)) return 0;
  const ratio = Math.max(stat, 0) / per;
  if (!Number.isFinite(ratio)) return 0;
  // Binary ratios such as 0.29/0.01 land just under the integer. Snap only that close.
  const nearest = Math.round(ratio);
  const steps = Math.abs(ratio - nearest) <= 1e-8 ? nearest : Math.floor(ratio);
  const raw = steps * gain;
  if (!Number.isFinite(raw)) return 0;
  return Math.min(cap, raw);
}

/** Turn a `convert` modifier into an `add` using a pre-convert panel. Other ops pass through. */
export function applyConvert(m: Modifier, panel: Record<string, number>): Modifier {
  if (m.op !== 'convert') return m;
  const spec = m.convert;
  const value = spec ? cappedConvert(panel[spec.stat] ?? 0, spec.per, spec.gain, spec.cap) : 0;
  return { ...m, op: 'add', value, stacks: undefined };
}

/** Sum of the additive values of every `add` modifier in the list. */
export function sumAdd(mods: readonly Modifier[]): number {
  let s = 0;
  for (const m of mods) if (m.op === 'add') s += addValue(m);
  return s;
}
