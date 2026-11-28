// Regression of the M2 estimate draft (参考用例草案 §4–§5). These are ESTIMATES, not
// acceptance values: they only check that the data and presets reproduce the draft's
// arithmetic. The draft writes combat ATK as 2231 + 999.5 × P; the engine rebuilds the
// panel as 999.5 × (1 + 93.4%) + 300 = 2233.0, so results are about 0.07% higher.
// The draft grid predates later confirmations (t115u / t117 / t119), so the 浮星祛暗 5-piece,
// 角, and 隐世回光 5-piece switches are turned off here to match it; current defaults are
// checked separately. These are estimates, not C01–C10 acceptance values.
import { beforeAll, describe, expect, it } from 'vitest';
import { evaluate } from '../../src/engine';
import { wuwaPlugin } from '../../src/games/wuwa/plugin';
import { hsinInput, hsinStep5Defaults, jinhsiInput, jinhsiStep2Defaults, jinhsiStep4Defaults, type JinhsiOptions } from '../../src/games/wuwa/scenario';
import type { GameData } from '../../src/schema/types';

let data: GameData;
beforeAll(async () => {
  data = await wuwaPlugin.loadData();
});

const draft4 = (): JinhsiOptions => ({ ...jinhsiStep4Defaults(), fuxing5pc: false, jueSkill: false, yinshi5pc: false });
function crit(i: ReturnType<typeof jinhsiInput>): number {
  const r = evaluate(wuwaPlugin, data, i);
  expect(r.issues.filter((x) => x.level === 'error')).toEqual([]);
  return r.steps[0]!.single.crit;
}
function zones(i: ReturnType<typeof jinhsiInput>): Record<string, number> {
  const r = evaluate(wuwaPlugin, data, i);
  return Object.fromEntries(r.steps[0]!.zones.map((z) => [z.key, z.value]));
}
const near = (actual: number, expected: number, tol = 0.002) => expect(Math.abs(actual / expected - 1)).toBeLessThan(tol);

describe('step 4 炳星, final realm, level 90 non-spectro enemy (draft §4.2, structure A)', () => {
  it('zones of the draft default: MV 51.8675, amplify 1.35, bonus 3.696, crit 3.108, unison ×1.09', () => {
    const z = zones(jinhsiInput('v', draft4()));
    expect(z.mv).toBeCloseTo(51.8675, 3);
    expect(z.amplify).toBeCloseTo(1.35, 10);
    expect(z.bonus).toBeCloseTo(3.696, 10);
    expect(z.other).toBeCloseTo(1.09, 10);
    expect(z.def! * z.res!).toBeCloseTo(0.451187, 5);
  });

  it.each([
    [false, false, 0, false, 811342],
    [true, false, 1, false, 1039689],
    [true, true, 0, false, 1096023],
    [false, false, 2, true, 1001584],
    [true, true, 2, true, 1353017],
  ])('suiyun %s, fuze %s, S3 %i, 隐世回光 %s ≈ %i', (suiyun, fuze, s3Stacks, yinshi5pc, expected) => {
    near(crit(jinhsiInput('v', { ...draft4(), suiyun, fuze, s3Stacks, yinshi5pc })), expected);
  });

  it('structure B gives 炳星 37.3363 (about 72% of structure A)', () => {
    expect(zones(jinhsiInput('v', { ...draft4(), mvStructure: 'B' })).mv).toBeCloseTo(37.3363, 3);
  });

  it('unison in the amplify zone instead: 1.35 → 1.44, 1 − 1.44 / (1.35 × 1.09) ≈ 2.1% lower (draft: "约 2.2%")', () => {
    const a = crit(jinhsiInput('v', draft4()));
    const b = crit(jinhsiInput('v', { ...draft4(), unisonZone: 'amplify' }));
    expect(zones(jinhsiInput('v', { ...draft4(), unisonZone: 'amplify' })).amplify).toBeCloseTo(1.44, 10);
    expect(1 - b / a).toBeCloseTo(1 - 1.44 / (1.35 * 1.09), 6);
  });

  it('P54 instead of P44 raises the bonus zone by 0.10 (3.696 → 3.796)', () => {
    expect(zones(jinhsiInput('v', { ...draft4(), spectroPreset: 'P54' })).bonus).toBeCloseTo(3.796, 10);
  });

  it('current defaults (5-piece, 角, 隐世回光) : bonus 4.156, 炳星 crit 1,300,025 vs draft 1,096,828', () => {
    const cur = jinhsiInput('v', jinhsiStep4Defaults());
    const z = zones(cur);
    expect(z.bonus).toBeCloseTo(4.156, 10);
    expect(z.base).toBeCloseTo(2922.688, 3);
    expect(Math.round(crit(cur))).toBe(1300025);
    expect(Math.round(crit(jinhsiInput('v', draft4())))).toBe(1096828);
  });
});

describe('step 2 (draft §4.3, §5)', () => {
  const d2 = (): JinhsiOptions => ({ ...jinhsiStep2Defaults(), fuxing5pc: false, jueSkill: false, yinshi5pc: false });
  it('炳星 with both 48% passives, outer realm, amplify 1.15 ≈ 85.9 万', () => {
    near(crit(jinhsiInput('v', d2())), 859000, 0.003);
  });
  it('移岁诛邪 two segments: S5 multiplicative ≈ 30.3 万, additive ≈ 15.8 万, +隐世回光 ≈ 31.8 万', () => {
    const lib = (o: Partial<JinhsiOptions>) =>
      crit(jinhsiInput('v', { ...d2(), ...o, hit: 'liberation1' })) + crit(jinhsiInput('v', { ...d2(), ...o, hit: 'liberation2' }));
    near(lib({ s5: 'mul' }), 303000, 0.005);
    near(lib({ s5: 'add' }), 158000, 0.005);
    near(lib({ s5: 'mul', yinshi5pc: true }), 318000, 0.005);
  });
});

describe('step 5 心 万阙垂天 final segment (draft §5: roughly 20–25 万)', () => {
  it('lies in the draft band without 守岸人 outro, and 15% higher with it (current default)', () => {
    const off = crit(hsinInput('v', { ...hsinStep5Defaults(), shorekeeperOutro: false }));
    const on = crit(hsinInput('v', hsinStep5Defaults()));
    expect(off).toBeGreaterThan(200000);
    expect(off).toBeLessThan(250000);
    expect(on / off).toBeCloseTo(1.51 / 1.36, 6);
  });
});
