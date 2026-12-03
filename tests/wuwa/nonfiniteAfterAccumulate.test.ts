// Overflow after zone multiply / accumulate: each zone can still be finite
// while the product or total is Infinity. evaluate() used to report ok=true.
import { describe, expect, it } from 'vitest';
import { calc, zoneValue } from '../helpers/calc';
import { input, mod } from '../helpers/builders';

function expectSilentOverflowFixed(r: ReturnType<typeof calc>, opts?: { finiteZones?: string[] }) {
  expect(r.ok).toBe(false);
  expect(r.issues.some((i) => i.code === 'engine.non-finite' && i.level === 'error')).toBe(true);
  expect(r.totalExpected).toBe(Infinity);
  expect(r.steps.length).toBeGreaterThan(0);
  for (const key of opts?.finiteZones ?? []) {
    expect(Number.isFinite(zoneValue(r, key)), key).toBe(true);
  }
}

describe('non-finite result after multiply or accumulate (wuwa fixtures)', () => {
  it('a modest harmonyAmp stays finite and ok', () => {
    const r = calc(input({ policies: { harmonyAmp: 100, harmonyResponders: 0 } }));
    expect(r.ok).toBe(true);
    expect(Number.isFinite(r.totalExpected)).toBe(true);
    expect(r.issues.some((i) => i.code === 'engine.non-finite')).toBe(false);
    expect(zoneValue(r, 'final')).toBeCloseTo(1.12, 12);
  });

  it('harmonyAmp overflow keeps Infinity and does not report success', () => {
    const r = calc(input({ policies: { harmonyAmp: 1e308, harmonyResponders: 0 } }));
    expectSilentOverflowFixed(r, { finiteZones: ['final'] });
    expect(zoneValue(r, 'final')).toBe(1 + (0.12 / 100) * 1e308);
  });

  it('count overflow keeps Infinity and does not report success', () => {
    const r = calc(input({}, { count: 1e308 }));
    expect(Number.isFinite(r.steps[0]!.single.expected)).toBe(true);
    expectSilentOverflowFixed(r);
    expect(r.steps[0]!.expected).toBe(Infinity);
  });

  it('a large negative enemy.res can overflow the product while the res zone stays finite', () => {
    const r = calc(input({ enemy: { level: 90, res: { fxfire: -1e308 } } }));
    expectSilentOverflowFixed(r, { finiteZones: ['res'] });
    expect(zoneValue(r, 'res')).toBe(1 + 1e308 / 2);
  });

  it('a single huge zone.bonus add overflows the product, not the zone itself', () => {
    const r = calc(input({ customModifiers: [mod('zone.bonus', 1e308)] }));
    expectSilentOverflowFixed(r, { finiteZones: ['bonus'] });
    expect(zoneValue(r, 'bonus')).toBe(1 + 1e308);
  });

  it('two huge zone.bonus adds still fail at the zone itself and zero the result', () => {
    const r = calc(input({ customModifiers: [mod('zone.bonus', 1e308), mod('zone.bonus', 1e308)] }));
    expect(r.ok).toBe(false);
    expect(r.issues.some((i) => i.code === 'engine.non-finite')).toBe(true);
    expect(r.steps).toEqual([]);
    expect(r.totalExpected).toBe(0);
  });
});
