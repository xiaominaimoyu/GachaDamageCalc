// 集谐终伤：终伤 +0.12% × 谐度破坏增幅（点）× 层数，层数 = 1 + 响应角色数。
// 只在 policies 同时给出两个数时生效。夹具数字，不入库。
import { describe, expect, it } from 'vitest';
import {
  formatHarmonyAmpWarning,
  HARMONY_AMP_ALERT_CODE,
  HARMONY_AMP_CHECK_THRESHOLD,
} from '../../src/games/wuwa/alerts';
import { concertoFinalBonus } from '../../src/games/wuwa/formulas';
import { gameData, hero, input, member, skill } from '../helpers/builders';
import { calc, zoneValue } from '../helpers/calc';

const fixedBase = { points: [{ level: 90, value: 1000 }] };

const ampWarning = (r: { warnings: string[] }) =>
  r.warnings.find((w) => w.startsWith(`${HARMONY_AMP_ALERT_CODE}:`));

describe('concerto final bonus', () => {
  it('adds 0.12% of the amp per point, once per stack', () => {
    expect(concertoFinalBonus(100, 0)).toBeCloseTo(0.12, 12);
    expect(concertoFinalBonus(100, 2)).toBeCloseTo(0.36, 12);
    expect(concertoFinalBonus(0, 4)).toBe(0);
  });

  it('floors responder count and ignores a negative count', () => {
    expect(concertoFinalBonus(100, 1.9)).toBeCloseTo(concertoFinalBonus(100, 1), 12);
    expect(concertoFinalBonus(100, -3)).toBeCloseTo(concertoFinalBonus(100, 0), 12);
  });

  it('clamps a negative amp so it cannot reduce final damage', () => {
    expect(concertoFinalBonus(-50, 2)).toBe(0);
    const plain = calc();
    const neg = calc(input({ policies: { harmonyAmp: -50, harmonyResponders: 2 } }));
    expect(zoneValue(neg, 'final')).toBeCloseTo(1, 12);
    expect(neg.totalExpected).toBeCloseTo(plain.totalExpected, 9);
    const expected = formatHarmonyAmpWarning('negative', { value: -50 });
    expect(ampWarning(neg)).toBe(`${expected.code}: ${expected.message}`);
    expect(expected.message).toBe(
      '谐度破坏增幅为 -50，公式没有负值这一支。这条加算按 0 计入最终伤害区。请改成 0 或正数。',
    );
    expect(ampWarning(plain)).toBeUndefined();
  });

  it('leaves the default fixture damage unchanged when the policies are absent', () => {
    const plain = calc();
    const partial = calc(input({ policies: { harmonyAmp: 100 } }));
    const zero = calc(input({ policies: { harmonyAmp: 0, harmonyResponders: 5 } }));
    expect(partial.totalExpected).toBeCloseTo(plain.totalExpected, 9);
    expect(zero.totalExpected).toBeCloseTo(plain.totalExpected, 9);
    expect(zoneValue(partial, 'final')).toBeCloseTo(1, 12);
    expect(zoneValue(zero, 'final')).toBeCloseTo(1, 12);
  });

  it('puts the bonus on the final zone and scales damage by that zone', () => {
    const plain = calc();
    const boosted = calc(input({ policies: { harmonyAmp: 100, harmonyResponders: 2 } }));
    expect(zoneValue(boosted, 'final')).toBeCloseTo(1.36, 12);
    expect(boosted.totalExpected).toBeCloseTo(plain.totalExpected * 1.36, 6);
    expect(zoneValue(boosted, 'amplify')).toBeCloseTo(zoneValue(plain, 'amplify'), 12);
  });

  it('does not feed the resonance harmony zone', () => {
    const data = gameData([
      hero({ id: 'fx.res', skills: [skill({ id: 'fx.res.s1', mechanism: 'resonance', fixedBase })] }),
    ]);
    const r = calc(
      input({
        main: member({ characterId: 'fx.res' }),
        policies: { harmonyAmp: 100, harmonyResponders: 0 },
        rotation: {
          name: 'r',
          steps: [{ action: { id: 'a', skillId: 'fx.res.s1', hitLabel: 'h1', skillLevel: 10 }, count: 1, toggles: [] }],
        },
      }),
      data,
    );
    expect(zoneValue(r, 'harmony')).toBeCloseTo(1, 12);
    expect(zoneValue(r, 'final')).toBeCloseTo(1.12, 12);
    expect(ampWarning(r)).toBeUndefined();
  });

  it('warns on a non-finite amp and does not emit the bonus', () => {
    const plain = calc();
    const cases: Array<[number, string]> = [
      [Number.NaN, 'NaN'],
      [Number.POSITIVE_INFINITY, 'Infinity'],
      [Number.NEGATIVE_INFINITY, '-Infinity'],
    ];
    for (const [amp, label] of cases) {
      const r = calc(input({ policies: { harmonyAmp: amp, harmonyResponders: 2 } }));
      expect(zoneValue(r, 'final')).toBeCloseTo(1, 12);
      expect(r.totalExpected).toBeCloseTo(plain.totalExpected, 9);
      expect(r.ok).toBe(true);
      const expected = formatHarmonyAmpWarning('nonfinite', { value: amp });
      expect(expected.message).toBe(
        `谐度破坏增幅不是有限数（${label}）。未生成集谐终伤加算，结果与未填该项时相同。请改成有限数字。`,
      );
      expect(ampWarning(r)).toBe(`${expected.code}: ${expected.message}`);
    }
    const badType = calc(input({ policies: { harmonyAmp: '100', harmonyResponders: 2 } }));
    expect(zoneValue(badType, 'final')).toBeCloseTo(1, 12);
    expect(badType.totalExpected).toBeCloseTo(plain.totalExpected, 9);
    const expectedType = formatHarmonyAmpWarning('nonfinite', { value: '100' });
    expect(expectedType.message).toBe(
      '谐度破坏增幅不是有限数（100）。未生成集谐终伤加算，结果与未填该项时相同。请改成有限数字。',
    );
    expect(ampWarning(badType)).toBe(`${expectedType.code}: ${expectedType.message}`);
  });

  it('does not invent an upper cap: a large finite amp is used as-is and does not warn', () => {
    const plain = calc();
    const huge = calc(input({ policies: { harmonyAmp: 1_000_000, harmonyResponders: 0 } }));
    expect(concertoFinalBonus(1_000_000, 0)).toBeCloseTo(1200, 12);
    expect(zoneValue(huge, 'final')).toBeCloseTo(1201, 6);
    expect(huge.totalExpected).toBeCloseTo(plain.totalExpected * 1201, 4);
    expect(ampWarning(huge)).toBeUndefined();
    expect(ampWarning(calc(input({ policies: { harmonyAmp: 100, harmonyResponders: 2 } })))).toBeUndefined();
    expect(ampWarning(calc(input({ policies: { harmonyAmp: 0, harmonyResponders: 5 } })))).toBeUndefined();
    expect(ampWarning(calc(input({ policies: { harmonyAmp: 100 } })))).toBeUndefined();
  });
});

describe('policy.harmony-amp copy', () => {
  it('uses the kebab-case code and fills placeholders for each kind', () => {
    expect(HARMONY_AMP_ALERT_CODE).toBe('policy.harmony-amp');
    expect(HARMONY_AMP_CHECK_THRESHOLD).toBeUndefined();

    const negative = formatHarmonyAmpWarning('negative', { value: -50 });
    expect(negative).toEqual({
      level: 'warn',
      code: 'policy.harmony-amp',
      message: '谐度破坏增幅为 -50，公式没有负值这一支。这条加算按 0 计入最终伤害区。请改成 0 或正数。',
    });

    const unusual = formatHarmonyAmpWarning('unusual', { value: 8000, checkThreshold: 500 });
    expect(unusual).toEqual({
      level: 'warn',
      code: 'policy.harmony-amp',
      message:
        '谐度破坏增幅为 8000，高于检查线 500。没有官方上限，计算未改这个值，终伤加算已按原值计入。请确认输入是否有误。',
    });

    const nonfinite = formatHarmonyAmpWarning('nonfinite', { value: Number.POSITIVE_INFINITY });
    expect(nonfinite).toEqual({
      level: 'warn',
      code: 'policy.harmony-amp',
      message: '谐度破坏增幅不是有限数（Infinity）。未生成集谐终伤加算，结果与未填该项时相同。请改成有限数字。',
    });
  });

  it('does not enable the unusual variant in validation while the threshold is pending', () => {
    expect(HARMONY_AMP_CHECK_THRESHOLD).toBeUndefined();
    const huge = calc(input({ policies: { harmonyAmp: 8000, harmonyResponders: 0 } }));
    expect(ampWarning(huge)).toBeUndefined();
    expect(zoneValue(huge, 'final')).toBeCloseTo(1 + concertoFinalBonus(8000, 0), 12);
  });
});
