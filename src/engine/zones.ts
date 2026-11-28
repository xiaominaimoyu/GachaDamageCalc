import type { Modifier } from '../schema/types';
import { addValue, mulFactor } from './modifiers';
import type { ZoneCombine, ZoneCtx } from './types';

/**
 * `1 + sum(add)`; a `set` modifier replaces the sum (last one wins);
 * every `mul` modifier then multiplies the result.
 */
export function onePlusSum(mods: readonly Modifier[]): number {
  let sum = 0;
  let setValue: number | undefined;
  for (const m of mods) {
    if (m.op === 'add') sum += addValue(m);
    else if (m.op === 'set') setValue = m.value;
  }
  let value = setValue ?? 1 + sum;
  for (const m of mods) if (m.op === 'mul') value *= mulFactor(m);
  return value;
}

/**
 * Modifiers are grouped by `group` (a modifier without a group is its own
 * group). Inside a group the values are `1 + sum`; groups multiply.
 */
export function product(mods: readonly Modifier[]): number {
  const groups = new Map<string, Modifier[]>();
  for (const m of mods) {
    const key = m.group ?? `#${m.id}`;
    const list = groups.get(key);
    if (list) list.push(m);
    else groups.set(key, [m]);
  }
  let value = 1;
  for (const list of groups.values()) value *= onePlusSum(list);
  return value;
}

export function combineZone(combine: ZoneCombine, ctx: ZoneCtx): number {
  switch (combine.kind) {
    case 'onePlusSum':
      return onePlusSum(ctx.mods);
    case 'product':
      return product(ctx.mods);
    case 'custom':
      return combine.fn(ctx);
  }
}
