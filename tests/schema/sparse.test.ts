import { describe, expect, it } from 'vitest';
import { lookupInterpolated, lookupSparse } from '../../src/schema/sparse';
import type { SparseTable } from '../../src/schema/types';

const table: SparseTable = {
  points: [
    { level: 1, value: 100 },
    { level: 20, value: 480 },
    { level: 90, value: 1880 },
  ],
};

describe('lookupSparse stays exact', () => {
  it('returns a recorded level', () => {
    expect(lookupSparse(table, 20)).toBe(480);
  });

  it('does not fill gaps', () => {
    expect(lookupSparse(table, 45)).toBeUndefined();
  });
});

describe('lookupInterpolated', () => {
  it('returns recorded levels unmarked', () => {
    expect(lookupInterpolated(table, 1)).toEqual({ value: 100, interpolated: false });
    expect(lookupInterpolated(table, 90)).toEqual({ value: 1880, interpolated: false });
  });

  it('fills a gap linearly and marks it as interpolated', () => {
    // 1 -> 20 spans 19 levels and 380 points, so level 10.5 is the midpoint; use 1 + 9.5.
    const hit = lookupInterpolated(table, 10)!;
    expect(hit.interpolated).toBe(true);
    expect(hit.value).toBeCloseTo(100 + (380 * 9) / 19, 6);
  });

  it('interpolates inside the second span too', () => {
    const hit = lookupInterpolated(table, 55)!;
    expect(hit.interpolated).toBe(true);
    expect(hit.value).toBeCloseTo(480 + (1400 * 35) / 70, 6);
  });

  it('never extrapolates below the first recorded level', () => {
    expect(lookupInterpolated({ points: [{ level: 20, value: 1 }] }, 1)).toBeUndefined();
  });

  it('never extrapolates above the last recorded level', () => {
    expect(lookupInterpolated(table, 91)).toBeUndefined();
  });

  it('a single recorded point covers only that level', () => {
    const one: SparseTable = { points: [{ level: 90, value: 412 }] };
    expect(lookupInterpolated(one, 90)).toEqual({ value: 412, interpolated: false });
    expect(lookupInterpolated(one, 89)).toBeUndefined();
    expect(lookupInterpolated(one, 1)).toBeUndefined();
  });

  it('handles unsorted points', () => {
    const shuffled: SparseTable = { points: [table.points[2]!, table.points[0]!, table.points[1]!] };
    expect(lookupInterpolated(shuffled, 55)?.value).toBeCloseTo(lookupInterpolated(table, 55)!.value, 6);
  });

  it('an empty table resolves nothing', () => {
    expect(lookupInterpolated({ points: [] }, 50)).toBeUndefined();
  });
});