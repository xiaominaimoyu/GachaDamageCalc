// Conditions against the real Wuwa panel: crit thresholds and party composition.
import { describe, expect, it } from 'vitest';
import { input, member, mod } from '../helpers/builders';
import { calc, zoneValue } from '../helpers/calc';

describe('wuwa condition gates', () => {
  it('a crit-rate threshold drops the bonus until the panel reaches it', () => {
    const m = mod('zone.bonus', 0.5);
    m.condition = { kind: 'statAtLeast', stat: 'critRate', value: 0.7 };
    const low = calc(input({ customModifiers: [m] }));
    expect(zoneValue(low, 'bonus')).toBe(1);
    expect(low.steps[0]!.inactive).toHaveLength(1);
    expect(low.steps[0]!.inactive[0]!.reason).toContain('critRate');

    const high = calc(input({ customModifiers: [m, mod('stat.critRate', 0.7)] }));
    expect(zoneValue(high, 'bonus')).toBeCloseTo(1.5, 12);
    expect(high.steps[0]!.inactive).toEqual([]);
  });

  it('party composition counts teammates regardless of their toggles', () => {
    const m = mod('zone.bonus', 0.5);
    m.condition = { kind: 'partyAttributeAtLeast', attribute: 'fxfire', count: 2 };
    const solo = calc(input({ customModifiers: [m] }));
    expect(zoneValue(solo, 'bonus')).toBe(1);
    const duo = calc(input({ customModifiers: [m], teammates: [member()] }));
    expect(zoneValue(duo, 'bonus')).toBeCloseTo(1.5, 12);
  });

  it('data without conditions is untouched', () => {
    const r = calc();
    for (const s of r.steps) expect(s.inactive).toEqual([]);
  });
});