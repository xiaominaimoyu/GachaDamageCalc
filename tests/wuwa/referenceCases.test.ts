// C01–C10 reference cases (参考用例草案 §3). The owner has not yet recorded exact
// single-hit numbers, so every case is pending and NO comparison is claimed as passed.
// When a number arrives, fill `observed` and the conditions; the Q2 rule below then applies:
// at least 9 of 10 within 1 % and all within 3 %.
import { describe, expect, it } from 'vitest';

interface ReferenceCase {
  id: string;
  what: string;
  observed: number | null; // exact in-game number, full digits
}

export const REFERENCE_CASES: ReferenceCase[] = [
  { id: 'C01', what: '第 4 步 炳星，终层，90 级，非衍射', observed: null },
  { id: 'C02', what: '第 4 步 熠日（单段或合计须注明），同 C01 条件', observed: null },
  { id: 'C03', what: '第 4 步 炳星，外层', observed: null },
  { id: 'C04', what: '第 4 步 炳星，100 级', observed: null },
  { id: 'C05', what: '第 4 步 炳星，120 级', observed: null },
  { id: 'C06', what: '第 4 步 炳星，衍射属性敌人', observed: null },
  { id: 'C07', what: '第 2 步 龙喷（炳星）', observed: null },
  { id: 'C08', what: '第 2 步 移岁诛邪 分段', observed: null },
  { id: 'C09', what: '第 5 步 心 万阙垂天 末段', observed: null },
  { id: 'C10', what: '备用（重复一次或换一层）', observed: null },
];

/** Q2 smoke rule for the M2 stage: ≥ 90 % of cases within 1 % and every case within 3 %. */
export function q2Passes(relErrors: number[]): boolean {
  if (relErrors.length === 0) return false;
  const within1 = relErrors.filter((e) => Math.abs(e) <= 0.01).length;
  return within1 >= Math.ceil(relErrors.length * 0.9) && relErrors.every((e) => Math.abs(e) <= 0.03);
}

describe('reference cases C01–C10', () => {
  it('there are exactly ten templates', () => {
    expect(REFERENCE_CASES.map((c) => c.id)).toEqual(['C01', 'C02', 'C03', 'C04', 'C05', 'C06', 'C07', 'C08', 'C09', 'C10']);
  });

  it('no case has a measured number yet, so the comparison is pending (not passed)', () => {
    expect(REFERENCE_CASES.filter((c) => c.observed !== null)).toEqual([]);
  });

  for (const c of REFERENCE_CASES) {
    it.skipIf(c.observed === null)(`${c.id} ${c.what} — pending: waiting for the exact in-game number`, () => {
      expect(c.observed).not.toBeNull();
    });
  }

  it('Q2 rule: 9/10 within 1 % and all within 3 % (fictional error lists)', () => {
    expect(q2Passes([0, 0.005, -0.009, 0.01, 0, 0, 0, 0, 0, 0.025])).toBe(true);
    expect(q2Passes([0, 0, 0, 0, 0, 0, 0, 0, 0.02, 0.025])).toBe(false); // only 8/10 within 1 %
    expect(q2Passes([0, 0, 0, 0, 0, 0, 0, 0, 0, 0.031])).toBe(false); // one above 3 %
    expect(q2Passes([])).toBe(false); // no data is never a pass
  });
});
