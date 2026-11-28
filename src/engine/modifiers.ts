import type { Modifier } from '../schema/types';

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

/** Sum of the additive values of every `add` modifier in the list. */
export function sumAdd(mods: readonly Modifier[]): number {
  let s = 0;
  for (const m of mods) if (m.op === 'add') s += addValue(m);
  return s;
}
