// 骇破 chain: algorithm and switches only. Every base value and modifier value below is a
// fixture, not a game number (decision D3: no real hack base values are stored).
import { describe, expect, it } from 'vitest';
import { evalArithmetic, factorParts, splitFactors } from '../../src/engine';
import { HACK_SWITCHES, chainFor, hackPolicyIssues, resolveHackSwitches, rotationOffsetSkills } from '../../src/games/wuwa/mechanisms';
import { gameData, hero, input, member, mod, skill } from '../helpers/builders';
import { calc, zoneValue } from '../helpers/calc';
import type { CalcInput, GameData } from '../../src/schema/types';

const fixedBase = { points: [{ level: 90, value: 1000 }, { level: 80, value: 800 }] };

const fxHero = hero({
  id: 'fx.hk',
  skills: [
    skill({ id: 'fx.hk.hack', mechanism: 'hack', fixedBase }),
    // a second hack-labelled skill of another damage type
    skill({ id: 'fx.hk.disable', mechanism: 'hack', dmgType: 'skill', nameType: 'skill', fixedBase }),
    skill({ id: 'fx.hk.res', mechanism: 'resonance', fixedBase }),
    skill({ id: 'fx.hk.direct' }),
  ],
});
const data = (): GameData => gameData([fxHero]);

const run = (skillIds: string[], extra: Partial<CalcInput> = {}): CalcInput =>
  input({
    main: member({ characterId: 'fx.hk' }),
    rotation: {
      name: 'r',
      steps: skillIds.map((id, i) => ({ action: { id: `a${i}`, skillId: id, hitLabel: 'h1', skillLevel: 10 }, count: 1, toggles: [] })),
    },
    ...extra,
  });
const pol = (p: Record<string, string>) => ({ policies: p });
const keys = (r: ReturnType<typeof calc>, step = 0) => r.steps[step]!.zones.map((z) => z.key);


describe('rotationOffsetSkills with effect steps', () => {
  it('skips steps that have no skillId (effect-only actions) when grouping offset types', () => {
    const i = run(['fx.hk.hack', 'fx.hk.res']);
    i.rotation.steps.splice(1, 0, {
      action: { id: 'fx', effectId: 'fx.effect', skillLevel: 10, stacks: 1 },
      count: 1,
      toggles: [],
    });
    expect(rotationOffsetSkills(i, data())).toEqual({ hack: ['fx.hk.hack'], resonance: ['fx.hk.res'] });
    const warned = hackPolicyIssues({ ...i, ...pol({ offsetExclusivity: 'warn' }) }, data());
    expect(warned.some((issue) => issue.code === 'hack.offset-mixed')).toBe(true);
  });
});

describe('hack chain defaults', () => {
  it('a hack skill gets its own chain: 偏谐 zones plus the boost and hack-only zones', () => {
    const r = calc(run(['fx.hk.hack']), data());
    expect(r.ok).toBe(true);
    expect(r.steps[0]!.mechanism).toBe('hack');
    expect(keys(r)).toEqual(['base', 'mv', 'hackMvBoost', 'harmony', 'hackVuln', 'def', 'res', 'final']);
  });

  it('the 偏谐 chain is untouched', () => {
    const r = calc(run(['fx.hk.res']), data());
    expect(keys(r)).toEqual(['base', 'mv', 'harmony', 'def', 'res', 'final']);
  });

  it('with no modifier fed in, hack damage equals 偏谐 damage on the same base (the new zones are 1)', () => {
    const r = calc(run(['fx.hk.hack', 'fx.hk.res']), data());
    expect(r.steps[0]!.single.expected).toBeCloseTo(r.steps[1]!.single.expected, 9);
    expect(zoneValue(r, 'hackMvBoost')).toBe(1);
    expect(zoneValue(r, 'hackVuln')).toBe(1);
  });

  it('defaults do not crit, ignore generic bonus/amplify, and still eat defence and resistance', () => {
    const mods = [mod('stat.critRate', 1), mod('stat.critDmg', 1), mod('zone.bonus', 0.5), mod('zone.amplify', 0.5), mod('zone.vulnerable', 0.5)];
    const base = calc(run(['fx.hk.hack']), data());
    const r = calc(run(['fx.hk.hack'], { customModifiers: mods }), data());
    expect(r.steps[0]!.single.noCrit).toBeCloseTo(r.steps[0]!.single.crit, 9);
    expect(r.steps[0]!.single.expected).toBeCloseTo(base.steps[0]!.single.expected, 9);
    expect(zoneValue(r, 'def')).toBeLessThan(1);
  });

  it('the switch table is the documented one and every default is an allowed option', () => {
    expect(Object.fromEntries(HACK_SWITCHES.map((s) => [s.key, s.default]))).toEqual({
      hackCanCrit: 'off',
      hackEatsAmplify: 'off',
      hackEatsBonus: 'off',
      hackEatsDef: 'on',
      hackEatsRes: 'on',
      hackEatsHarmony: 'on',
      offsetExclusivity: 'warn',
      hackBoostStacking: 'add',
      hackBoostCombine: 'sameZone',
    });
    for (const s of HACK_SWITCHES) {
      expect(s.options).toContain(s.default);
      expect(s.ref).toMatch(/^F\d\d$/);
    }
  });

  it('a hack-labelled skill of another damage type uses the same chain', () => {
    const r = calc(run(['fx.hk.disable']), data());
    expect(r.steps[0]!.mechanism).toBe('hack');
    expect(keys(r)).toEqual(keys(calc(run(['fx.hk.hack']), data())));
  });
});

describe('hack damage 倍率提升 (zone.hackMvBoost)', () => {
  // stacked generic boost plus an extra increment at full stacks (fixture values)
  const stackedBoost = [mod('zone.hackMvBoost', 0.07), mod('zone.hackMvBoost', 0.07), mod('zone.hackMvBoost', 0.03)];

  it('adds inside the zone by default', () => {
    const r = calc(run(['fx.hk.hack'], { customModifiers: stackedBoost }), data());
    expect(zoneValue(r, 'hackMvBoost')).toBeCloseTo(1.17, 12);
    const plain = calc(run(['fx.hk.hack']), data());
    expect(r.steps[0]!.single.expected / plain.steps[0]!.single.expected).toBeCloseTo(1.17, 9);
  });

  it('multiplies when hackBoostStacking=multiply', () => {
    const r = calc(run(['fx.hk.hack'], { customModifiers: stackedBoost, ...pol({ hackBoostStacking: 'multiply' }) }), data());
    expect(zoneValue(r, 'hackMvBoost')).toBeCloseTo(1.07 * 1.07 * 1.03, 12);
  });

  it('a stackable entry counts its layers like any other modifier', () => {
    const layered = { ...mod('zone.hackMvBoost', 0.07), id: 'fx.layer', stacks: { max: 2, default: 2 } };
    const r = calc(run(['fx.hk.hack'], { customModifiers: [layered] }), data());
    expect(zoneValue(r, 'hackMvBoost')).toBeCloseTo(1.14, 12);
  });

  it('never reaches 偏谐 or direct damage', () => {
    const feed = [mod('zone.hackMvBoost', 0.5), mod('zone.hackSkillBoost', 0.5), mod('zone.hackVuln', 0.5)];
    const plain = calc(run(['fx.hk.res', 'fx.hk.direct']), data());
    const r = calc(run(['fx.hk.res', 'fx.hk.direct'], { customModifiers: feed }), data());
    expect(r.steps[0]!.single.expected).toBeCloseTo(plain.steps[0]!.single.expected, 9);
    expect(r.steps[1]!.single.expected).toBeCloseTo(plain.steps[1]!.single.expected, 9);
  });

  it('a skill-specific boost shares the zone by default and gets its own zone with separateZone', () => {
    const feed = [mod('zone.hackMvBoost', 0.07), mod('zone.hackSkillBoost', 0.41)];
    const same = calc(run(['fx.hk.hack'], { customModifiers: feed }), data());
    expect(zoneValue(same, 'hackMvBoost')).toBeCloseTo(1.48, 12);
    expect(keys(same)).not.toContain('hackSkillBoost');
    const sep = calc(run(['fx.hk.hack'], { customModifiers: feed, ...pol({ hackBoostCombine: 'separateZone' }) }), data());
    expect(zoneValue(sep, 'hackMvBoost')).toBeCloseTo(1.07, 12);
    expect(zoneValue(sep, 'hackSkillBoost')).toBeCloseTo(1.41, 12);
  });
});

describe('hack-only 增伤 (zone.hackVuln)', () => {
  it('can express a "骇破伤害提升 X%" source, and only for hack damage', () => {
    const feed = [mod('zone.hackVuln', 0.37)];
    const r = calc(run(['fx.hk.hack', 'fx.hk.res'], { customModifiers: feed }), data());
    expect(zoneValue(r, 'hackVuln', 0)).toBeCloseTo(1.37, 12);
    expect(r.steps[1]!.zones.some((z) => z.key === 'hackVuln')).toBe(false);
    const plain = calc(run(['fx.hk.hack']), data());
    expect(r.steps[0]!.single.expected / plain.steps[0]!.single.expected).toBeCloseTo(1.37, 9);
  });

  it('a toggle-gated source follows the rotation step toggles', () => {
    const gated = mod('zone.hackVuln', 0.37, { toggle: 'fx.t' });
    const off = calc(run(['fx.hk.hack'], { customModifiers: [gated] }), data());
    expect(zoneValue(off, 'hackVuln')).toBe(1);
    const i = run(['fx.hk.hack'], { customModifiers: [gated] });
    i.rotation.steps[0]!.toggles = ['fx.t'];
    expect(zoneValue(calc(i, data()), 'hackVuln')).toBeCloseTo(1.37, 12);
  });
});

describe('hack chain switches', () => {
  const generic = [mod('stat.critRate', 1), mod('stat.critDmg', 1), mod('zone.bonus', 0.5), mod('zone.amplify', 0.2), mod('zone.vulnerable', 0.3)];
  const dmg = (p: Record<string, string>, mods = generic) => calc(run(['fx.hk.hack'], { customModifiers: mods, ...pol(p) }), data());

  it('hackCanCrit=on adds the crit zone', () => {
    const r = dmg({ hackCanCrit: 'on' });
    expect(keys(r)).toContain('crit');
    expect(r.steps[0]!.single.crit).toBeGreaterThan(r.steps[0]!.single.noCrit);
    expect(r.steps[0]!.single.expected).toBeCloseTo(r.steps[0]!.single.crit, 9); // rate 100% in the fixture
  });

  it('hackEatsAmplify=on adds 加深 and 易伤; hackEatsBonus=on adds 加成', () => {
    const a = dmg({ hackEatsAmplify: 'on' });
    expect(zoneValue(a, 'amplify')).toBeCloseTo(1.2, 12);
    expect(zoneValue(a, 'vulnerable')).toBeCloseTo(1.3, 12);
    expect(keys(a)).not.toContain('bonus');
    const b = dmg({ hackEatsBonus: 'on' });
    expect(zoneValue(b, 'bonus')).toBeCloseTo(1.5, 12);
    expect(keys(b)).not.toContain('amplify');
  });

  it('hackEatsDef / hackEatsRes / hackEatsHarmony = off drop their zones', () => {
    const none = dmg({ hackEatsDef: 'off', hackEatsRes: 'off', hackEatsHarmony: 'off' });
    expect(keys(none)).toEqual(['base', 'mv', 'hackMvBoost', 'hackVuln', 'final']);
    const full = dmg({});
    expect(none.steps[0]!.single.expected / full.steps[0]!.single.expected).toBeCloseTo(1 / (zoneValue(full, 'def') * zoneValue(full, 'res')), 9);
  });

  it('an unknown switch value falls back to the default and warns', () => {
    const r = dmg({ hackCanCrit: 'maybe' });
    expect(keys(r)).not.toContain('crit');
    expect(r.warnings.some((w) => w.startsWith('hack.policy-invalid'))).toBe(true);
    expect(resolveHackSwitches({ hackCanCrit: 'maybe' }).invalid).toEqual(['hackCanCrit']);
    expect(calc(run(['fx.hk.hack']), data()).warnings.some((w) => w.startsWith('hack.policy-invalid'))).toBe(false);
  });

  const invalidSamples = [
    ['maybe', 'maybe'],
    ['empty string', ''],
    ['uppercase ON', 'ON'],
    ['number 1', 1],
    ['boolean true', true],
  ] as const;

  it.each(
    HACK_SWITCHES.flatMap((def) =>
      invalidSamples.map(([label, value]) => ({ key: def.key, fallback: def.default, label, value })),
    ),
  )('$key with $label falls back to $fallback and warns once', ({ key, fallback, value }) => {
    const policies = { [key]: value };
    const resolved = resolveHackSwitches(policies);
    expect(resolved.values[key]).toBe(fallback);
    expect(resolved.invalid).toEqual([key]);

    const r = calc(run(['fx.hk.hack'], { policies }), data());
    const plain = calc(run(['fx.hk.hack']), data());
    expect(keys(r)).toEqual(keys(plain));
    expect(r.steps[0]!.single.expected).toBeCloseTo(plain.steps[0]!.single.expected, 9);
    expect(r.warnings.filter((w) => w.startsWith('hack.policy-invalid'))).toHaveLength(1);
    // default-on switches: a kept invalid value would be read as off and drop these zones
    expect(keys(r)).toEqual(expect.arrayContaining(['def', 'res', 'harmony']));
    expect(keys(r)).not.toContain('crit');
  });

  it('chainFor keeps the old one-argument behaviour for the other mechanisms', () => {
    expect(chainFor('resonance').map((z) => z.key)).toEqual(['base', 'mv', 'harmony', 'def', 'res', 'final']);
    expect(chainFor(undefined)).toBe(chainFor('direct'));
    expect(chainFor('hack').map((z) => z.key)).toContain('hackMvBoost');
  });

  it.each(['__proto__', 'constructor', 'toString', 'hasOwnProperty'] as const)(
    'chainFor(%s) falls back to the direct chain and evaluate does not throw',
    (key) => {
      const direct = chainFor('direct').map((z) => z.key);
      expect(chainFor(key).map((z) => z.key)).toEqual(direct);
      const r = calc(
        input({
          main: member({ characterId: 'fx.proto' }),
          rotation: {
            name: 'r',
            steps: [{ action: { id: 'a', skillId: 'fx.proto.s1', hitLabel: 'h1', skillLevel: 10 }, count: 1, toggles: [] }],
          },
        }),
        gameData([hero({ id: 'fx.proto', skills: [skill({ id: 'fx.proto.s1', mechanism: key, fixedBase })] })]),
      );
      expect(r.ok).toBe(true);
      expect(r.steps[0]!.zones.map((z) => z.key)).toEqual(direct);
    },
  );

  it('every switch combination re-computes to the same damage from the zone expressions', () => {
    const feed = [...generic, mod('zone.hackMvBoost', 0.15), mod('zone.hackSkillBoost', 0.2), mod('zone.hackVuln', 0.37), mod('zone.harmony', 0.3), mod('zone.final', 0.1)];
    const combos: Record<string, string>[] = [
      {},
      { hackCanCrit: 'on', hackEatsAmplify: 'on', hackEatsBonus: 'on' },
      { hackEatsDef: 'off', hackEatsRes: 'off', hackBoostCombine: 'separateZone', hackBoostStacking: 'multiply' },
    ];
    for (const p of combos) {
      const r = dmg(p, feed);
      const zones = r.steps[0]!.zones;
      expect(splitFactors(zones.map((z) => z.expr!).join(' * ')).length).toBe(zones.length);
      let product = 1;
      for (const z of zones) product *= evalArithmetic(factorParts(z.expr!).expr);
      expect(Math.abs(product - r.steps[0]!.single.expected) / r.steps[0]!.single.expected).toBeLessThan(1e-9);
    }
  });
});

describe('offsetExclusivity (骇破 vs 震谐 offsets)', () => {
  const both = ['fx.hk.hack', 'fx.hk.res'];

  it('coexist, when set explicitly, changes nothing and stays silent', () => {
    const plain = calc(run(both, pol({ offsetExclusivity: 'coexist' })), data());
    expect(plain.steps.every((s) => s.single.expected > 0)).toBe(true);
    expect(plain.warnings.some((w) => w.startsWith('hack.offset-mixed'))).toBe(false);
    expect(keys(plain, 1)).toEqual(['base', 'mv', 'harmony', 'def', 'res', 'final']);
  });

  it('warn is the default: mixed rotations warn, numbers stay the same, solo stays silent', () => {
    const silent = calc(run(both, pol({ offsetExclusivity: 'coexist' })), data());
    const def = calc(run(both), data());
    const w = calc(run(both, pol({ offsetExclusivity: 'warn' })), data());
    expect(def.warnings.some((x) => x.startsWith('hack.offset-mixed'))).toBe(true);
    expect(w.warnings.some((x) => x.startsWith('hack.offset-mixed'))).toBe(true);
    expect(def.warnings.some((x) => x.includes('不改计算结果') && !x.includes('开关 warn'))).toBe(true);
    expect(def.totalExpected).toBeCloseTo(silent.totalExpected, 9);
    expect(w.totalExpected).toBeCloseTo(silent.totalExpected, 9);
    const solo = calc(run(['fx.hk.hack']), data());
    expect(solo.warnings.some((x) => x.startsWith('hack.offset-mixed'))).toBe(false);
  });

  it('keepHack drops the 震谐 step, keepResonance drops the hack step', () => {
    const plain = calc(run(both), data());
    const kh = calc(run(both, pol({ offsetExclusivity: 'keepHack' })), data());
    expect(kh.steps[0]!.single.expected).toBeCloseTo(plain.steps[0]!.single.expected, 9);
    expect(kh.steps[1]!.single.expected).toBe(0);
    expect(kh.warnings.some((x) => x.startsWith('F39'))).toBe(true);
    const kr = calc(run(both, pol({ offsetExclusivity: 'keepResonance' })), data());
    expect(kr.steps[0]!.single.expected).toBe(0);
    expect(kr.steps[1]!.single.expected).toBeCloseTo(plain.steps[1]!.single.expected, 9);
  });

  it('with only one offset type in the rotation the keep switches change nothing', () => {
    const plain = calc(run(['fx.hk.hack', 'fx.hk.direct']), data());
    const kh = calc(run(['fx.hk.hack', 'fx.hk.direct'], pol({ offsetExclusivity: 'keepResonance' })), data());
    expect(kh.totalExpected).toBeCloseTo(plain.totalExpected, 9);
  });

  it('direct damage is never dropped', () => {
    const r = calc(run(['fx.hk.hack', 'fx.hk.res', 'fx.hk.direct'], pol({ offsetExclusivity: 'keepHack' })), data());
    expect(r.steps[2]!.single.expected).toBeGreaterThan(0);
  });
});
