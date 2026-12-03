// 带上限的属性转化：每满 per 点来源属性，给目标加上 gain，不超过 cap。
// 来源读面板快照键（energyRegen 等），不是 stat.* 目标名。夹具数字。
import { describe, expect, it } from 'vitest';
import { cappedConvert } from '../../src/engine/modifiers';
import { modifierSchema } from '../../src/schema/validate';
import type { Modifier } from '../../src/schema/types';
import { input, mod } from '../helpers/builders';
import { calc, zoneValue } from '../helpers/calc';

function convertMod(target: string, convert: { stat: string; per: number; gain: number; cap: number }): Modifier {
  const m = mod(target, 0);
  (m as { op: string }).op = 'convert';
  (m as { convert?: typeof convert }).convert = convert;
  return m;
}

describe('capped convert', () => {
  it('counts whole steps of the source stat and stops at the cap', () => {
    expect(cappedConvert(0.25, 0.01, 0.001, 0.25)).toBeCloseTo(0.025, 12);
    expect(cappedConvert(0.009, 0.01, 0.001, 0.25)).toBe(0);
    expect(cappedConvert(10, 0.01, 0.001, 0.25)).toBeCloseTo(0.25, 12);
    expect(cappedConvert(0, 0.01, 0.001, 0.25)).toBe(0);
    expect(cappedConvert(-1, 1, 0.003, 0.15)).toBe(0);
    expect(cappedConvert(20, 1, 0.003, 0.15)).toBeCloseTo(0.06, 12);
    expect(cappedConvert(100, 1, 0.003, 0.15)).toBeCloseTo(0.15, 12);
  });

  it('parses add without a convert block and convert with one', () => {
    expect(modifierSchema.safeParse(mod('stat.atkPct', 0.1)).success).toBe(true);
    const ok = convertMod('stat.atkPct', { stat: 'energyRegen', per: 0.01, gain: 0.001, cap: 0.25 });
    expect(modifierSchema.safeParse(ok).success).toBe(true);
    const missing = mod('stat.atkPct', 0);
    (missing as { op: string }).op = 'convert';
    expect(modifierSchema.safeParse(missing).success).toBe(false);
    const stray = mod('stat.atkPct', 0.1);
    (stray as { convert?: object }).convert = { stat: 'atk', per: 1, gain: 0.1, cap: 0.2 };
    expect(modifierSchema.safeParse(stray).success).toBe(false);
  });

  it('keeps add and mul results when no convert modifier is present', () => {
    const plain = calc();
    const marked = calc(input());
    expect(marked.totalExpected).toBeCloseTo(plain.totalExpected, 9);
    const mixed = calc(input({
      customModifiers: [mod('zone.bonus', 0.2), mod('zone.bonus', 2, { op: 'mul' })],
    }));
    expect(zoneValue(mixed, 'bonus')).toBeCloseTo(2.4, 12);
    const atk = calc(input({ customModifiers: [mod('stat.atkPct', 0.1)] }));
    expect(zoneValue(atk, 'base')).toBeCloseTo(2600 * 1.1, 6);
  });

  it('turns energy regen into attack percent once, capped', () => {
    const step = convertMod('stat.atkPct', { stat: 'energyRegen', per: 0.01, gain: 0.001, cap: 0.25 });
    const modest = calc(input({ customModifiers: [mod('stat.energyRegen', 0.25), step] }));
    expect(zoneValue(modest, 'base')).toBeCloseTo(2600 * 1.025, 6);
    const capped = calc(input({
      customModifiers: [mod('stat.energyRegen', 10), convertMod('stat.atkPct', { stat: 'energyRegen', per: 0.01, gain: 0.001, cap: 0.25 })],
    }));
    expect(zoneValue(capped, 'base')).toBeCloseTo(2600 * 1.25, 6);
  });

  it('lets a panel threshold see the converted attack', () => {
    const gate = mod('zone.bonus', 0.5);
    gate.condition = { kind: 'statAtLeast', stat: 'atk', value: 2700 };
    const regen = mod('stat.energyRegen', 0.5);
    const off = calc(input({ customModifiers: [gate, regen] }));
    expect(zoneValue(off, 'bonus')).toBe(1);
    expect(zoneValue(off, 'base')).toBeCloseTo(2600, 6);
    const on = calc(input({
      customModifiers: [gate, regen, convertMod('stat.atkPct', { stat: 'energyRegen', per: 0.01, gain: 0.001, cap: 0.5 })],
    }));
    expect(on.steps[0]!.inactive).toEqual([]);
    expect(zoneValue(on, 'base')).toBeCloseTo(2600 * 1.05, 6);
    expect(zoneValue(on, 'bonus')).toBeCloseTo(1.5, 12);
  });

  it('does not let stacks multiply a capped convert', () => {
    const stacked = convertMod('stat.atkPct', { stat: 'energyRegen', per: 0.01, gain: 0.001, cap: 0.25 });
    stacked.stacks = { max: 3, default: 3 };
    expect(modifierSchema.safeParse(stacked).success).toBe(false);
    const r = calc(input({ customModifiers: [mod('stat.energyRegen', 10), stacked] }));
    expect(zoneValue(r, 'base')).toBeCloseTo(2600 * 1.25, 6);
  });

  it('rounds a binary ratio that lands on a whole step', () => {
    expect(cappedConvert(0.29, 0.01, 1, 100)).toBe(29);
    expect(cappedConvert(0.3, 0.1, 0.01, 1)).toBeCloseTo(0.03, 12);
    expect(cappedConvert(0.285, 0.01, 1, 100)).toBe(28);
  });

  it('returns 0 when the step count is not finite, and a zero cap stays zero', () => {
    expect(cappedConvert(1, 1e-320, 1, 1)).toBe(0);
    expect(cappedConvert(1, 1e-320, 0, 1)).toBe(0);
    expect(cappedConvert(1, 0.01, 1, 0)).toBe(0);
    const r = calc(input({
      customModifiers: [mod('stat.energyRegen', 1), convertMod('stat.atkPct', { stat: 'energyRegen', per: 0.01, gain: 0.001, cap: 0 })],
    }));
    expect(zoneValue(r, 'base')).toBeCloseTo(2600, 6);
  });

  it('reads the pre-convert panel, including a convert that targets its own source stat', () => {
    const fromRegen = convertMod('stat.atkPct', { stat: 'energyRegen', per: 0.01, gain: 0.001, cap: 0.5 });
    const fromAtk = convertMod('zone.bonus', { stat: 'atk', per: 2700, gain: 0.2, cap: 1 });
    const chained = calc(input({ customModifiers: [mod('stat.energyRegen', 0.5), fromRegen, fromAtk] }));
    expect(zoneValue(chained, 'base')).toBeCloseTo(2600 * 1.05, 6);
    expect(zoneValue(chained, 'bonus')).toBeCloseTo(1, 12);
    const self = calc(input({
      customModifiers: [convertMod('stat.atkPct', { stat: 'atk', per: 2600, gain: 0.1, cap: 1 })],
    }));
    expect(zoneValue(self, 'base')).toBeCloseTo(2600 * 1.1, 6);
  });

  it('warns when the source stat is not on the panel, and keeps a negative gain', () => {
    const unknown = calc(input({
      customModifiers: [convertMod('stat.atkPct', { stat: 'notAStat', per: 1, gain: 0.5, cap: 1 })],
    }));
    expect(zoneValue(unknown, 'base')).toBeCloseTo(2600, 6);
    expect(unknown.warnings.some((w) => w.startsWith('convert.stat-unknown'))).toBe(true);
    expect(cappedConvert(0.02, 0.01, -0.1, 1)).toBeCloseTo(-0.2, 12);
  });
});
