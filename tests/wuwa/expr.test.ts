// The expression text is a protocol, not decoration: splitting a step on " * "
// at depth 0 and evaluating each factor must reproduce the engine's numbers.
import { describe, expect, it } from 'vitest';
import { evalArithmetic, factorParts, splitFactors } from '../../src/engine';
import type { CalcMode } from '../../src/engine';
import { input, mod } from '../helpers/builders';
import { calc } from '../helpers/calc';

const MODES: CalcMode[] = ['noCrit', 'crit', 'expected'];
const rel = (a: number, b: number) => Math.abs(a - b) / Math.max(1e-12, Math.abs(b));

describe('zone expression text is re-computable', () => {
  it('every zone emits a non-empty expr and a step splits into one factor per zone', () => {
    const r = calc(
      input({
        customModifiers: [
          mod('zone.bonus', 0.5),
          mod('zone.amplify', 0.2),
          mod('zone.other.x', 0.1, { group: 'x' }),
        ],
      }),
    );
    for (const mode of MODES) {
      const zones = r.steps[0]!.zonesByMode[mode];
      expect(zones.length).toBeGreaterThan(0);
      for (const z of zones) expect((z.expr ?? '').length).toBeGreaterThan(0);
      const step = zones.map((z) => z.expr!).join(' * ');
      expect(splitFactors(step).length).toBe(zones.length);
    }
  });

  it('evaluating each factor reproduces the zone value; their product reproduces damage', () => {
    const r = calc(
      input({
        customModifiers: [
          mod('zone.bonus', 0.5),
          mod('zone.vulnerable', 0.25),
          mod('zone.final', 0.12),
          mod('zone.other.x', 0.1, { group: 'x' }),
          mod('zone.other.y', -0.1, { group: 'y' }),
        ],
      }),
    );
    for (const mode of MODES) {
      const zones = r.steps[0]!.zonesByMode[mode];
      let product = 1;
      for (const z of zones) {
        const v = evalArithmetic(factorParts(z.expr!).expr);
        expect(rel(v, z.value)).toBeLessThan(1e-9);
        product *= v;
      }
      expect(rel(product, r.steps[0]!.single[mode])).toBeLessThan(1e-9);
    }
  });

  it('set replaces the add sum and mul multiplies it, both re-computable', () => {
    const r = calc(
      input({
        customModifiers: [
          mod('zone.bonus', 0.5),
          mod('zone.bonus', 0.2, { op: 'set' }),
          mod('zone.bonus', 1.1, { op: 'mul' }),
        ],
      }),
    );
    const z = r.steps[0]!.zones.find((x) => x.key === 'bonus')!;
    // onePlusSum: set replaces the sum (0.2); mul value is the factor itself (1.1).
    expect(z.value).toBeCloseTo(0.2 * 1.1, 12);
    expect(evalArithmetic(factorParts(z.expr!).expr)).toBeCloseTo(z.value, 9);
  });

  it('negative adds and ungrouped product entries re-compute', () => {
    const r = calc(
      input({
        customModifiers: [mod('zone.amplify', -0.1), mod('zone.other.solo', 0.2)],
      }),
    );
    for (const key of ['amplify', 'other']) {
      const z = r.steps[0]!.zones.find((x) => x.key === key)!;
      expect(evalArithmetic(factorParts(z.expr!).expr)).toBeCloseTo(z.value, 9);
    }
  });

  it('a messy modifier label still parses', () => {
    const m = mod('zone.bonus', 0.3);
    m.label = '共鸣链 3：自身暴击伤害 +60%（队伍中的角色附加【聚爆效应】时）';
    const r = calc(input({ customModifiers: [m] }));
    const z = r.steps[0]!.zones.find((x) => x.key === 'bonus')!;
    expect(rel(evalArithmetic(factorParts(z.expr!).expr), z.value)).toBeLessThan(1e-9);
  });

  it('the crit factor is the only one that differs between modes', () => {
    const r = calc(input({ customModifiers: [mod('stat.critRate', 0.4), mod('stat.critDmg', 1.2)] }));
    const byMode = MODES.map((mode) => r.steps[0]!.zonesByMode[mode]);
    const keys = byMode[0]!.map((z) => z.key);
    for (let i = 0; i < keys.length; i++) {
      const exprs = byMode.map((zs) => zs[i]!.expr);
      if (keys[i] === 'crit') expect(new Set(exprs).size).toBe(3);
      else expect(new Set(exprs).size).toBe(1);
    }
  });

  it('only the owning zone gets the uncertainty suffix; truncation notices do not', () => {
    const high = calc(input({ enemy: { level: 90, res: { fxfire: 0.9 } } }));
    const hz = high.steps[0]!.zones;
    expect(hz.find((z) => z.key === 'res')!.expr!.endsWith('（未核实）')).toBe(true);
    expect(hz.find((z) => z.key === 'bonus')!.expr!.endsWith('（未核实）')).toBe(false);

    const clamped = calc(input({ customModifiers: [mod('stat.critRate', 2)] }));
    const cz = clamped.steps[0]!.zones;
    expect(clamped.warnings.some((w) => w.startsWith('F08'))).toBe(true);
    expect(cz.find((z) => z.key === 'crit')!.expr!.includes('（未核实）')).toBe(false);
  });
});