import { describe, expect, it } from 'vitest';
import { diffMode, diffResults } from '../../src/ui/diff';
import { input, mod } from '../helpers/builders';
import { calc } from '../helpers/calc';

describe('result diff', () => {
  it('the same input twice diffs to zero everywhere', () => {
    const a = calc();
    const d = diffResults(a, calc());
    expect(d.rotationChanged).toBe(false);
    for (const m of ['noCrit', 'crit', 'expected'] as const) {
      expect(d.total[m].status).toBe('same');
      expect(d.total[m].delta).toBe(0);
    }
    for (const s of d.steps) {
      expect(s.kind).toBe('both');
      for (const m of ['noCrit', 'crit', 'expected'] as const) expect(s.modes[m].status).toBe('same');
    }
  });

  it('raising a bonus moves the diff up with a matching percent', () => {
    const a = calc();
    const b = calc(input({ customModifiers: [mod('zone.bonus', 0.5)] }));
    const d = diffResults(a, b);
    expect(d.total.crit.status).toBe('add');
    expect(d.total.crit.delta).toBeGreaterThan(0);
    expect(d.total.crit.percent).toBeCloseTo((d.total.crit.delta / a.totalCrit) * 100, 9);
    expect(d.steps[0]!.modes.crit.status).toBe('add');
  });

  it('a longer rotation marks extra steps and flags the change', () => {
    const base = input();
    const step = base.rotation.steps[0]!;
    const a = calc(base);
    const b = calc(input({ rotation: { name: 'r', steps: [step, { ...step, count: 2 }] } }));
    const d = diffResults(a, b);
    expect(d.rotationChanged).toBe(true);
    expect(d.steps[0]!.kind).toBe('both');
    expect(d.steps[1]!.kind).toBe('added');
    const back = diffResults(b, a);
    expect(back.steps[1]!.kind).toBe('removed');
  });

  it('percent is null when the before value is zero', () => {
    expect(diffMode(0, 5).percent).toBeNull();
    expect(diffMode(0, 0).status).toBe('same');
    expect(diffMode(5, 0).status).toBe('minus');
  });
});