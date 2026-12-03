// 集谐终伤：终伤 +0.12% × 谐度破坏增幅（点）× 层数，层数 = 1 + 响应角色数。
// 只在 policies 同时给出两个数时生效。夹具数字，不入库。
import { describe, expect, it } from 'vitest';
import { concertoFinalBonus } from '../../src/games/wuwa/formulas';
import { gameData, hero, input, member, skill } from '../helpers/builders';
import { calc, zoneValue } from '../helpers/calc';

const fixedBase = { points: [{ level: 90, value: 1000 }] };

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
  });
});
