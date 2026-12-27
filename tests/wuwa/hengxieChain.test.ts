// 恒谐 chain: algorithm and switches only. Every base value and modifier value below is a
// fixture, not a game number. No shipped record uses the hengxie mechanism.
import { describe, expect, it } from 'vitest';
import {
  HENGXIE_SWITCHES,
  HACK_SWITCHES,
  applyOffset,
  chainFor,
  hengxieChain,
  hengxiePolicyIssues,
  resolveHengxieSwitches,
} from '../../src/games/wuwa/mechanisms';
import { resolveWuwaStatParts } from '../../src/games/wuwa/stats';
import { gameData, hero, input, member, mod, skill } from '../helpers/builders';
import { calc, zoneValue } from '../helpers/calc';
import type { CalcInput, GameData, PolicyValue } from '../../src/schema/types';

const fixedBase = { points: [{ level: 90, value: 1000 }, { level: 80, value: 800 }] };

const fxHero = hero({
  id: 'fx.hx',
  skills: [
    skill({ id: 'fx.hx.hx', mechanism: 'hengxie' }),
    skill({ id: 'fx.hx.hxfixed', mechanism: 'hengxie', fixedBase }),
    skill({ id: 'fx.hx.hphp', mechanism: 'hengxie', scalesWith: 'hp', fixedBase }),
    skill({ id: 'fx.hx.hack', mechanism: 'hack', fixedBase }),
    skill({ id: 'fx.hx.res', mechanism: 'resonance', fixedBase }),
    skill({ id: 'fx.hx.direct' }),
  ],
});
const data = (): GameData => gameData([fxHero]);

const run = (skillIds: string[], extra: Partial<CalcInput> = {}): CalcInput =>
  input({
    main: member({ characterId: 'fx.hx' }),
    rotation: {
      name: 'r',
      steps: skillIds.map((id, i) => ({ action: { id: `a${i}`, skillId: id, hitLabel: 'h1', skillLevel: 10 }, count: 1, toggles: [] })),
    },
    ...extra,
  });
const pol = (p: Record<string, PolicyValue>) => ({ policies: p });
const keys = (r: ReturnType<typeof calc>, step = 0) => r.steps[step]!.zones.map((z) => z.key);
const codes = (r: ReturnType<typeof calc>) => r.issues.map((i) => i.code);
const ATK = { hengxieBase: 'atk' };

describe('hengxie switch table', () => {
  it('has the eleven documented switches with the conservative defaults', () => {
    expect(HENGXIE_SWITCHES.map((s) => [s.ref, s.key, s.default])).toEqual([
      ['F41', 'hengxieCanCrit', 'off'],
      ['F42', 'hengxieBase', 'unresolved'],
      ['F43', 'hengxieMvModifiers', 'off'],
      ['F44', 'hengxieEatsBonus', 'off'],
      ['F45', 'hengxieEatsAmplify', 'off'],
      ['F46', 'hengxieEatsVulnerable', 'off'],
      ['F47', 'hengxieEatsRes', 'on'],
      ['F48', 'hengxieEatsFinal', 'off'],
      ['F49', 'hengxieIndependentBonus', 'off'],
      ['F50', 'hengxieInterferenceStacking', 'off'],
      ['F51', 'hengxieInterferenceRelation', 'warn'],
    ]);
    for (const s of HENGXIE_SWITCHES) expect(s.options).toContain(s.default);
    expect(HACK_SWITCHES).toHaveLength(9);
  });

  it('missing policies resolve to the defaults', () => {
    const { values, invalid } = resolveHengxieSwitches(undefined);
    expect(invalid).toEqual([]);
    for (const s of HENGXIE_SWITCHES) expect(values[s.key]).toBe(s.default);
  });

  const invalidSamples: [string, unknown][] = [
    ['unknown string', 'maybe'],
    ['empty string', ''],
    ['uppercase', 'ON'],
    ['number', 1],
    ['boolean', true],
    ['null', null],
  ];

  it.each(
    HENGXIE_SWITCHES.flatMap((def) => invalidSamples.map(([label, value]) => ({ key: def.key, fallback: def.default, label, value }))),
  )('$key with $label falls back to $fallback', ({ key, fallback, value }) => {
    const resolved = resolveHengxieSwitches({ [key]: value } as unknown as Record<string, PolicyValue>);
    expect(resolved.values[key]).toBe(fallback);
    expect(resolved.invalid).toEqual([key]);
  });

  it.each(HENGXIE_SWITCHES.map((d) => d.key))('%s invalid value warns once when the rotation has a hengxie step', (key) => {
    const r = calc(run(['fx.hx.hx'], pol({ ...ATK, [key]: 'maybe' })), data());
    expect(r.issues.filter((i) => i.code === 'hengxie.policy-invalid')).toHaveLength(1);
  });

  it('invalid hengxie policies are silent when the rotation has no hengxie step', () => {
    const r = calc(run(['fx.hx.direct', 'fx.hx.hack'], pol({ hengxieCanCrit: 'maybe', hengxieBase: 3, hengxieEatsRes: '' })), data());
    expect(r.ok).toBe(true);
    expect(codes(r).some((c) => c.startsWith('hengxie.'))).toBe(false);
    expect(hengxiePolicyIssues(run(['fx.hx.direct'], pol({ hengxieBase: 'atk' })), data())).toEqual([]);
  });
});

describe('hengxie base (F42)', () => {
  it('the default base is unresolved: the calculation fails with an explicit error and no numbers', () => {
    const r = calc(run(['fx.hx.hx']), data());
    expect(r.ok).toBe(false);
    expect(r.steps).toEqual([]);
    const issue = r.issues.find((i) => i.code === 'hengxie.base-unresolved');
    expect(issue?.level).toBe('error');
    expect(issue?.message).toContain('恒谐伤害的倍率基数未核实（UNVERIFIED），未给出计算结果。恒谐相关规则未经核实。');
    expect(codes(r)).not.toContain('base.level-missing');
  });

  it('each hengxie step reports the unresolved base once', () => {
    const r = calc(run(['fx.hx.hx', 'fx.hx.direct', 'fx.hx.hx']), data());
    expect(codes(r).filter((c) => c === 'hengxie.base-unresolved')).toHaveLength(2);
  });

  it('an unresolved base on a skill that records fixedBase still gives no estimate', () => {
    const r = calc(run(['fx.hx.hxfixed']), data());
    expect(r.ok).toBe(false);
    expect(codes(r)).toContain('hengxie.base-unresolved');
  });

  it('with a chosen base the default chain is base x raw multiplier x resistance', () => {
    const r = calc(run(['fx.hx.hx'], pol(ATK)), data());
    expect(r.ok).toBe(true);
    expect(r.steps[0]!.mechanism).toBe('hengxie');
    expect(keys(r)).toEqual(['base', 'mv', 'res']);
    // panel atk 2000 + weapon 600 = 2600, mv 2, res 0 -> 1
    expect(zoneValue(r, 'base')).toBe(2600);
    expect(zoneValue(r, 'mv')).toBe(2);
    expect(zoneValue(r, 'res')).toBe(1);
    expect(r.steps[0]!.single.expected).toBe(5200);
    expect(r.steps[0]!.warnings.some((w) => w.startsWith('F42'))).toBe(true);
    expect(r.steps[0]!.warnings.some((w) => w.startsWith('F30'))).toBe(false);
  });

  it('atk / hp / def read the panel of that stat and ignore fixedBase and the recorded scalesWith', () => {
    const atk = calc(run(['fx.hx.hphp'], pol({ hengxieBase: 'atk' })), data());
    const hp = calc(run(['fx.hx.hphp'], pol({ hengxieBase: 'hp' })), data());
    const def = calc(run(['fx.hx.hphp'], pol({ hengxieBase: 'def' })), data());
    expect(zoneValue(atk, 'base')).toBe(2600);
    expect(zoneValue(hp, 'base')).toBe(10000);
    expect(zoneValue(def, 'base')).toBe(1000);
    const parts = resolveWuwaStatParts(run(['fx.hx.hphp'], pol({ hengxieBase: 'hp' })), data(), [], run(['fx.hx.hphp']).rotation.steps[0]!);
    expect(parts.white).toBe(10000);
  });

  it('panel percentages of the chosen stat apply', () => {
    const r = calc(run(['fx.hx.hx'], { ...pol({ hengxieBase: 'def' }), customModifiers: [mod('stat.defPct', 0.5), mod('stat.atkPct', 1)] }), data());
    expect(zoneValue(r, 'base')).toBe(1500);
  });

  it('fixed reads only the skill fixedBase, and errors when it is missing', () => {
    const ok = calc(run(['fx.hx.hxfixed'], pol({ hengxieBase: 'fixed' })), data());
    expect(ok.ok).toBe(true);
    expect(zoneValue(ok, 'base')).toBe(1000);
    const missing = calc(run(['fx.hx.hx'], pol({ hengxieBase: 'fixed' })), data());
    expect(missing.ok).toBe(false);
    expect(codes(missing)).toContain('hengxie.fixed-base-missing');
  });
});

describe('hengxie zones follow the switches', () => {
  const base = () => calc(run(['fx.hx.hx'], pol(ATK)), data());

  it('F41 crit: off keeps crit out, on adds the crit zone', () => {
    const mods = [mod('stat.critRate', 0.5), mod('stat.critDmg', 1)];
    const off = calc(run(['fx.hx.hx'], { ...pol(ATK), customModifiers: mods }), data());
    expect(keys(off)).not.toContain('crit');
    expect(off.steps[0]!.single.crit).toBe(off.steps[0]!.single.noCrit);
    const on = calc(run(['fx.hx.hx'], { ...pol({ ...ATK, hengxieCanCrit: 'on' }), customModifiers: mods }), data());
    expect(keys(on)).toContain('crit');
    expect(on.steps[0]!.single.crit).toBeCloseTo(off.steps[0]!.single.crit * on.steps[0]!.zonesByMode.crit.find((z) => z.key === 'crit')!.value, 9);
    expect(zoneValue(on, 'crit')).toBeGreaterThan(1);
  });

  it('F43 multiplier modifiers: off uses the raw multiplier, on uses the mv zone', () => {
    const mods = [mod('mv.add', 1), mod('mv.mul', 0.5)];
    const off = calc(run(['fx.hx.hx'], { ...pol(ATK), customModifiers: mods }), data());
    expect(zoneValue(off, 'mv')).toBe(2);
    const on = calc(run(['fx.hx.hx'], { ...pol({ ...ATK, hengxieMvModifiers: 'on' }), customModifiers: mods }), data());
    // structure A: (raw + add) * (1 + mul)
    expect(zoneValue(on, 'mv')).toBeCloseTo(4.5, 12);
    const onB = calc(
      run(['fx.hx.hx'], { policies: { ...ATK, hengxieMvModifiers: 'on', mvStructure: 'B' }, customModifiers: mods }),
      data(),
    );
    expect(zoneValue(onB, 'mv')).toBeCloseTo(2 * 1.5 + 1, 12);
  });

  it.each([
    ['hengxieEatsBonus', 'bonus', 'zone.bonus'],
    ['hengxieEatsAmplify', 'amplify', 'zone.amplify'],
    ['hengxieEatsVulnerable', 'vulnerable', 'zone.vulnerable'],
    ['hengxieEatsFinal', 'final', 'zone.final'],
  ])('%s: off ignores %s, on includes it', (key, zone, target) => {
    const mods = [mod(target, 0.5)];
    const off = calc(run(['fx.hx.hx'], { ...pol(ATK), customModifiers: mods }), data());
    expect(keys(off)).not.toContain(zone);
    expect(off.steps[0]!.single.expected).toBe(base().steps[0]!.single.expected);
    const on = calc(run(['fx.hx.hx'], { ...pol({ ...ATK, [key]: 'on' }), customModifiers: mods }), data());
    expect(keys(on)).toContain(zone);
    expect(on.steps[0]!.single.expected).toBeCloseTo(base().steps[0]!.single.expected * 1.5, 9);
  });

  it('F47 resistance: on by default, off removes the zone', () => {
    const res = (policies: Record<string, string>) =>
      calc(run(['fx.hx.hx'], { policies, enemy: { level: 90, res: { fxfire: 0.2 } } }), data());
    const on = res(ATK);
    expect(keys(on)).toContain('res');
    expect(zoneValue(on, 'res')).toBeCloseTo(0.8, 12);
    const off = res({ ...ATK, hengxieEatsRes: 'off' });
    expect(keys(off)).not.toContain('res');
    expect(off.steps[0]!.single.expected).toBe(5200);
  });

  it('F49 separateZone adds its own zone fed by zone.hengxieBonus', () => {
    const mods = [mod('zone.hengxieBonus', 0.25), mod('zone.bonus', 0.5)];
    const off = calc(run(['fx.hx.hx'], { ...pol(ATK), customModifiers: mods }), data());
    expect(off.steps[0]!.single.expected).toBe(5200);
    const sep = calc(run(['fx.hx.hx'], { ...pol({ ...ATK, hengxieIndependentBonus: 'separateZone' }), customModifiers: mods }), data());
    expect(keys(sep)).toContain('hengxieBonus');
    expect(zoneValue(sep, 'hengxieBonus')).toBeCloseTo(1.25, 12);
    const sepBonus = calc(
      run(['fx.hx.hx'], { ...pol({ ...ATK, hengxieIndependentBonus: 'separateZone', hengxieEatsBonus: 'on' }), customModifiers: mods }),
      data(),
    );
    expect(zoneValue(sepBonus, 'bonus')).toBeCloseTo(1.5, 12);
    expect(zoneValue(sepBonus, 'hengxieBonus')).toBeCloseTo(1.25, 12);
  });

  it('F49 sameZone merges into the bonus zone only when bonus is on, otherwise warns and skips', () => {
    const mods = [mod('zone.hengxieBonus', 0.25), mod('zone.bonus', 0.5)];
    const merged = calc(
      run(['fx.hx.hx'], { ...pol({ ...ATK, hengxieIndependentBonus: 'sameZone', hengxieEatsBonus: 'on' }), customModifiers: mods }),
      data(),
    );
    expect(keys(merged)).not.toContain('hengxieBonus');
    expect(zoneValue(merged, 'bonus')).toBeCloseTo(1.75, 12);
    const skipped = calc(run(['fx.hx.hx'], { ...pol({ ...ATK, hengxieIndependentBonus: 'sameZone' }), customModifiers: mods }), data());
    expect(skipped.steps[0]!.single.expected).toBe(5200);
    expect(codes(skipped)).toContain('hengxie.independent-bonus-skipped');
  });

  it('F50 interference stacking: off ignores, add sums, multiply multiplies', () => {
    const a = mod('zone.hengxieInterference', 0.2);
    const b = mod('zone.hengxieInterference', 0.3);
    const off = calc(run(['fx.hx.hx'], { ...pol(ATK), customModifiers: [a, b] }), data());
    expect(off.steps[0]!.single.expected).toBe(5200);
    const add = calc(run(['fx.hx.hx'], { ...pol({ ...ATK, hengxieInterferenceStacking: 'add' }), customModifiers: [a, b] }), data());
    expect(zoneValue(add, 'hengxieInterference')).toBeCloseTo(1.5, 12);
    const mul = calc(run(['fx.hx.hx'], { ...pol({ ...ATK, hengxieInterferenceStacking: 'multiply' }), customModifiers: [a, b] }), data());
    expect(zoneValue(mul, 'hengxieInterference')).toBeCloseTo(1.2 * 1.3, 12);
  });

  it('the chain never contains defence, harmony, other or effect zones, for any switch combination', () => {
    const combos: Record<string, string>[] = [{}];
    for (const s of HENGXIE_SWITCHES) for (const o of s.options) combos.push({ [s.key]: o });
    combos.push(Object.fromEntries(HENGXIE_SWITCHES.map((s) => [s.key, s.options[s.options.length - 1]!])));
    for (const c of combos) {
      const ks = hengxieChain(resolveHengxieSwitches(c).values).map((z) => z.key);
      for (const banned of ['def', 'harmony', 'other', 'effectAmplify', 'hackMvBoost', 'hackVuln', 'offsetVoid']) {
        expect(ks).not.toContain(banned);
      }
      expect(ks).toContain('base');
      expect(ks).toContain('mv');
    }
  });

  it('chainFor routes hengxie before the direct fallback and leaves other mechanisms alone', () => {
    expect(chainFor('hengxie').map((z) => z.key)).toEqual(['base', 'mv', 'res']);
    expect(chainFor('direct').map((z) => z.key)).toContain('def');
    expect(chainFor('unknown-mechanism').map((z) => z.key)).toEqual(chainFor('direct').map((z) => z.key));
  });
});

describe('official offset exclusivity', () => {
  it('applyOffset covers the four cases and keeps no state', () => {
    expect(applyOffset(null, 'hengxie')).toEqual({ offset: 'hengxie', removed: null });
    expect(applyOffset('hengxie', 'resonance')).toEqual({ offset: 'resonance', removed: 'hengxie' });
    expect(applyOffset('hack', 'hengxie')).toEqual({ offset: 'hengxie', removed: 'hack' });
    expect(applyOffset('hengxie', 'hengxie')).toEqual({ offset: 'hengxie', removed: null });
  });

  it('a mixed rotation warns hengxie.offset-exclusive without changing numbers', () => {
    for (const other of ['fx.hx.res', 'fx.hx.hack']) {
      const mixed = calc(run(['fx.hx.hx', other], pol(ATK)), data());
      const alone = calc(run(['fx.hx.hx'], pol(ATK)), data());
      expect(codes(mixed)).toContain('hengxie.offset-exclusive');
      expect(mixed.steps[0]!.single.expected).toBe(alone.steps[0]!.single.expected);
      const issue = mixed.issues.find((i) => i.code === 'hengxie.offset-exclusive')!;
      expect(issue.level).toBe('warn');
      expect(issue.message).not.toMatch(/UNVERIFIED/);
    }
  });

  it('only hengxie steps, or no hengxie step, do not raise the offset warning', () => {
    expect(codes(calc(run(['fx.hx.hx', 'fx.hx.hx'], pol(ATK)), data()))).not.toContain('hengxie.offset-exclusive');
    expect(codes(calc(run(['fx.hx.res', 'fx.hx.hack']), data()))).not.toContain('hengxie.offset-exclusive');
  });

  it('F51 relation: warn by default on mixed rotations, coexist is silent, dropHengxie zeroes only hengxie steps', () => {
    const mixedWarn = calc(run(['fx.hx.hx', 'fx.hx.hack'], pol(ATK)), data());
    expect(codes(mixedWarn)).toContain('hengxie.interference-relation');
    const coexist = calc(run(['fx.hx.hx', 'fx.hx.hack'], pol({ ...ATK, hengxieInterferenceRelation: 'coexist' })), data());
    expect(codes(coexist)).not.toContain('hengxie.interference-relation');
    expect(coexist.steps[0]!.single.expected).toBe(mixedWarn.steps[0]!.single.expected);
    const drop = calc(run(['fx.hx.hx', 'fx.hx.hack'], pol({ ...ATK, hengxieInterferenceRelation: 'dropHengxie' })), data());
    expect(drop.ok).toBe(true);
    expect(drop.steps[0]!.single.expected).toBe(0);
    expect(drop.steps[1]!.single.expected).toBe(mixedWarn.steps[1]!.single.expected);
    expect(codes(drop)).toContain('hengxie.interference-dropped');
    const dropAlone = calc(run(['fx.hx.hx'], pol({ ...ATK, hengxieInterferenceRelation: 'dropHengxie' })), data());
    expect(dropAlone.steps[0]!.single.expected).toBe(5200);
    const onlyHx = calc(run(['fx.hx.hx'], pol(ATK)), data());
    expect(codes(onlyHx)).not.toContain('hengxie.interference-relation');
  });
});

describe('non-hengxie calculations are unchanged by hengxie policies', () => {
  it('direct, hack and resonance results, zones and warnings do not move', () => {
    const ids = ['fx.hx.direct', 'fx.hx.hack', 'fx.hx.res'];
    const plain = calc(run(ids), data());
    const withPolicies = calc(
      run(ids, pol({ hengxieBase: 'hp', hengxieCanCrit: 'on', hengxieEatsBonus: 'on', hengxieInterferenceRelation: 'dropHengxie' })),
      data(),
    );
    expect(withPolicies.steps).toEqual(plain.steps);
    expect(withPolicies.warnings).toEqual(plain.warnings);
    expect(withPolicies.totalExpected).toBe(plain.totalExpected);
  });
});
