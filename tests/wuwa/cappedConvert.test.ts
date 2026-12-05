// 带上限的属性转化：每满 per 点来源属性，给目标加上 gain，不超过 cap。
// 来源读面板快照键（energyRegen 等），不是 stat.* 目标名。夹具数字。
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { cappedConvert } from '../../src/engine/modifiers';
import { convertBlockSchema, modifierSchema } from '../../src/schema/validate';
import { CONVERT_PER_FLOOR, isConvertPerAllowed } from '../../src/schema/limits';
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

// per 下限机制。生产下限是 D6 裁定的 1e-3（CONVERT_PER_FLOOR，含等号）。
// TEST_FLOOR 仍只用于验证「下限可参数化」的机制，不是第二个生产值。
describe('convert per floor mechanism', () => {
  const TEST_FLOOR = 0.25; // 夹具数字，仅用于测试机制
  const JUST_BELOW = 9.999e-4; // 略低于 1e-3，用于边界

  it('exposes the decided floor 1e-3, inclusive, and rejects anything below it', () => {
    expect(CONVERT_PER_FLOOR).toBe(1e-3);
    expect(isConvertPerAllowed(CONVERT_PER_FLOOR)).toBe(true);
    expect(isConvertPerAllowed(1e-3)).toBe(true);
    expect(isConvertPerAllowed(0.01)).toBe(true);
    expect(isConvertPerAllowed(JUST_BELOW)).toBe(false);
    expect(isConvertPerAllowed(1e-4)).toBe(false);
    expect(isConvertPerAllowed(1e-300)).toBe(false);
  });

  it('rejects zero, negative, NaN and infinite per whatever the floor', () => {
    for (const per of [0, -0, -1, -1e-9, Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY]) {
      expect(isConvertPerAllowed(per), String(per)).toBe(false);
      expect(isConvertPerAllowed(per, TEST_FLOOR), String(per)).toBe(false);
      const m = convertMod('stat.atkPct', { stat: 'atk', per, gain: 0.1, cap: 1 });
      expect(modifierSchema.safeParse(m).success, String(per)).toBe(false);
    }
  });

  it('applies the floor inclusively in the schema block', () => {
    const block = convertBlockSchema(TEST_FLOOR);
    const at = block.safeParse({ stat: 'atk', per: TEST_FLOOR, gain: 0.1, cap: 1 });
    expect(at.success).toBe(true);
    const below = block.safeParse({ stat: 'atk', per: TEST_FLOOR - 1e-9, gain: 0.1, cap: 1 });
    expect(below.success).toBe(false);
    if (!below.success) expect(below.error.issues[0]!.path).toEqual(['per']);
    expect(block.safeParse({ stat: 'atk', per: TEST_FLOOR * 4, gain: 0.1, cap: 1 }).success).toBe(true);
  });

  it('makes the engine contribute 0 for a per below the floor', () => {
    expect(cappedConvert(10, 0.1, 0.1, 5, TEST_FLOOR)).toBe(0);
    expect(cappedConvert(10, TEST_FLOOR, 0.1, 5, TEST_FLOOR)).toBeCloseTo(4, 12);
    expect(cappedConvert(10, 0.1, 0.1, 5)).toBeCloseTo(5, 12); // 0.1 仍高于裁定下限 1e-3
    expect(cappedConvert(10, 1e-3, 0.1, 5)).toBeCloseTo(5, 12); // 下限本身通过
    expect(cappedConvert(10, JUST_BELOW, 0.1, 5)).toBe(0);
    expect(cappedConvert(10, 1e-300, 0.1, 5)).toBe(0);
  });

  it('rejects a production per below 1e-3 in the schema, and accepts 1e-3 itself', () => {
    const at = convertMod('stat.atkPct', { stat: 'atk', per: 1e-3, gain: 0.1, cap: 1 });
    expect(modifierSchema.safeParse(at).success).toBe(true);
    const below = convertMod('stat.atkPct', { stat: 'atk', per: JUST_BELOW, gain: 0.1, cap: 1 });
    const parsed = modifierSchema.safeParse(below);
    expect(parsed.success).toBe(false);
    if (!parsed.success) expect(parsed.error.issues[0]!.path).toEqual(['convert', 'per']);
    expect(modifierSchema.safeParse(convertMod('stat.atkPct', { stat: 'atk', per: 1e-300, gain: 0.1, cap: 1 })).success).toBe(false);
  });

  it('warns convert.per-below-floor for a modifier that bypassed the schema', () => {
    const zero = convertMod('stat.atkPct', { stat: 'energyRegen', per: 0, gain: 0.001, cap: 0.25 });
    const r0 = calc(input({ customModifiers: [mod('stat.energyRegen', 1), zero] }));
    expect(zoneValue(r0, 'base')).toBeCloseTo(2600, 6);
    expect(r0.warnings.some((w) => w.startsWith('convert.per-below-floor'))).toBe(true);
    const tiny = convertMod('stat.atkPct', { stat: 'energyRegen', per: 1e-4, gain: 0.001, cap: 0.25 });
    const rTiny = calc(input({ customModifiers: [mod('stat.energyRegen', 1), tiny] }));
    expect(zoneValue(rTiny, 'base')).toBeCloseTo(2600, 6);
    expect(rTiny.warnings.some((w) => w.startsWith('convert.per-below-floor'))).toBe(true);
    const good = convertMod('stat.atkPct', { stat: 'energyRegen', per: 0.01, gain: 0.001, cap: 0.25 });
    const ok = calc(input({ customModifiers: [mod('stat.energyRegen', 1), good] }));
    expect(ok.warnings.some((w) => w.startsWith('convert.per-below-floor'))).toBe(false);
    const atFloor = convertMod('stat.atkPct', { stat: 'energyRegen', per: 1e-3, gain: 0.001, cap: 0.25 });
    const rFloor = calc(input({ customModifiers: [mod('stat.energyRegen', 1), atFloor] }));
    expect(rFloor.warnings.some((w) => w.startsWith('convert.per-below-floor'))).toBe(false);
  });
});

describe('convert per floor against shipped data', () => {
  function jsonFiles(dir: string): string[] {
    return readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
      e.isDirectory() ? jsonFiles(join(dir, e.name)) : e.name.endsWith('.json') ? [join(dir, e.name)] : [],
    );
  }
  function converts(value: unknown, out: { per: unknown }[] = []): { per: unknown }[] {
    if (Array.isArray(value)) value.forEach((v) => converts(v, out));
    else if (value && typeof value === 'object') {
      const rec = value as Record<string, unknown>;
      if (rec.op === 'convert' || rec.convert !== undefined) out.push({ per: (rec.convert as { per?: unknown } | undefined)?.per });
      Object.values(rec).forEach((v) => converts(v, out));
    }
    return out;
  }

  it('lets every convert block in data/ through the 1e-3 floor', () => {
    const files = jsonFiles(join(__dirname, '..', '..', 'data'));
    expect(files.length).toBeGreaterThan(0);
    for (const f of files) {
      for (const c of converts(JSON.parse(readFileSync(f, 'utf8')))) {
        expect(typeof c.per === 'number' && isConvertPerAllowed(c.per), `${f} per=${String(c.per)}`).toBe(true);
      }
    }
  });
});
