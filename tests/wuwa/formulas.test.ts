// Milestone M1 (1): at least one test per implemented formula row F01-F04, F06-F11, F13-F17.
// Test names start with the formula id so the clause-coverage test can find them.
// All numbers are fictional; expected values are hand-computed from the plan's formulas.
import { describe, expect, it } from 'vitest';
import {
  defenseCoefficient,
  defenseZone,
  enemyDefense,
  resistanceZone,
} from '../../src/games/wuwa/formulas';
import { any, gameData, hero, input, member, mod, skill, weapon } from '../helpers/builders';
import { calc, zoneValue } from '../helpers/calc';

const close = (a: number, b: number, digits = 9) => expect(a).toBeCloseTo(b, digits);

describe('F01 total formula: zones multiply', () => {
  it('F01 damage equals base x mv x amplify x bonus x vulnerable x crit x other x def x res x final', () => {
    const r = calc(
      input({
        customModifiers: [
          mod('zone.amplify', 0.2),
          mod('zone.bonus', 0.5),
          mod('zone.other.x', 0.1),
          mod('enemy.res.reduce', 0.1),
        ],
        enemy: { level: 90, res: { fxfire: 0.3 } },
      }),
    );
    const zones = r.steps[0]!.zones;
    const byKey = Object.fromEntries(zones.map((z) => [z.key, z.value]));
    const keys = ['base', 'mv', 'amplify', 'bonus', 'vulnerable', 'crit', 'other', 'def', 'res', 'final'];
    const product = keys.reduce((acc, k) => acc * byKey[k]!, 1);
    close(r.steps[0]!.single.expected, product, 6);
    // noCrit has crit zone 1
    close(r.steps[0]!.single.noCrit, product / byKey.crit!, 6);
    expect(zones.map((z) => z.key)).toEqual(keys);
  });

  it('F01 rotation total = sum(single use x count)', () => {
    const base = input();
    const step = base.rotation.steps[0]!;
    const i = input({
      rotation: { name: 'r', steps: [{ ...step, count: 2 }, { ...step, count: 3 }] },
    });
    const r = calc(i);
    close(r.totalNoCrit, r.steps[0]!.single.noCrit * 5, 6);
    close(r.totalExpected, r.steps[0]!.single.expected * 5, 6);
  });
});

describe('F02 base stat: ATK', () => {
  it('F02 ATK = (character + weapon base) x (1 + sum ATK%) + flat', () => {
    // (2000 + 600) x (1 + 0.2 + 0.1) + 100 = 3480
    const r = calc(input({ customModifiers: [mod('stat.atkPct', 0.2), mod('stat.atkPct', 0.1), mod('stat.atkFlat', 100)] }));
    close(zoneValue(r, 'base'), 3480);
  });

  it('F02 weapon substat and echo stats feed the same sums', () => {
    const w = weapon({ subStat: { stat: 'atkPct', value: { points: [{ level: 90, value: 0.3 }] } } });
    const i = input({
      main: member({
        echoes: [{ setId: 'none', cost: 4, echoName: 'e1', mainStats: [{ stat: 'atkPct', value: 0.1 }], subStats: [{ stat: 'atkFlat', value: 50 }] }],
      }),
    });
    // 2600 x (1 + 0.3 + 0.1) + 50 = 3690
    close(zoneValue(calc(i, gameData([hero()], [w])), 'base'), 3690);
  });
});

describe('F03 base stat: HP / DEF scaling', () => {
  it('F03 an HP-scaling skill uses the HP panel with the same form', () => {
    const h = hero({ skills: [skill({ id: 'fx.hero.s1', scalesWith: 'hp' })] });
    // 10000 x (1 + 0.2) + 500 = 12500 (weapon base ATK does not apply)
    const r = calc(input({ customModifiers: [mod('stat.hpPct', 0.2), mod('stat.hpFlat', 500), mod('stat.atkPct', 0.9)] }), gameData([h]));
    close(zoneValue(r, 'base'), 12500);
  });

  it('F03 a DEF-scaling skill uses the DEF panel', () => {
    const h = hero({ skills: [skill({ id: 'fx.hero.s1', scalesWith: 'def' })] });
    const r = calc(input({ customModifiers: [mod('stat.defPct', 0.5)] }), gameData([h]));
    close(zoneValue(r, 'base'), 1500);
  });
});

describe('F04 motion value', () => {
  const customs = [mod('mv.add', 0.5), mod('mv.mul', 0.2)];
  it('F04 default structure A: (raw + add) x (1 + mul)', () => {
    // raw 2 at skill level 10
    close(zoneValue(calc(input({ customModifiers: customs })), 'mv'), 3);
  });

  it('F04 structure B is selectable by policy: raw x (1 + mul) + add', () => {
    close(zoneValue(calc(input({ customModifiers: customs, policies: { mvStructure: 'B' } })), 'mv'), 2.9);
  });

  it('F04 warns when additive and multiplicative changes coexist', () => {
    expect(calc(input({ customModifiers: customs })).warnings.some((w) => w.startsWith('F04'))).toBe(true);
    expect(calc(input({ customModifiers: [mod('mv.add', 0.5)] })).warnings.some((w) => w.startsWith('F04'))).toBe(false);
  });

  it('F04 sparse tables: a level that was not entered is an error and is not interpolated', () => {
    const r = calc(input({}, { action: { id: 'a', skillId: 'fx.hero.s1', skillLevel: 7 } }));
    expect(r.ok).toBe(false);
    expect(r.issues.some((i) => i.code === 'mv.level-missing')).toBe(true);
  });

  it('F04 chain mv changes apply to their skill and hit only', () => {
    const h = hero({
      skills: [skill({ id: 'fx.hero.s1', hits: [{ label: 'h1', mv: { points: [{ level: 10, value: 2 }] } }, { label: 'h2', mv: { points: [{ level: 10, value: 4 }] } }] })],
      chain: [{ index: 1, effects: [], mvChanges: [{ skillId: 'fx.hero.s1', hitLabel: 'h2', kind: 'multiplicative', value: 0.5 }], provenance: hero().provenance }],
    });
    const run = (hit: string, chain: number) =>
      zoneValue(calc(input({ main: member({ chain }) }, { action: { id: 'a', skillId: 'fx.hero.s1', hitLabel: hit, skillLevel: 10 } }), gameData([h])), 'mv');
    close(run('h2', 1), 6);
    close(run('h2', 0), 4);
    close(run('h1', 1), 2);
  });
});

describe('F06 bonus zone', () => {
  it('F06 bonus = 1 + sum of matching bonuses (element, skill type, all)', () => {
    const r = calc(
      input({
        customModifiers: [
          mod('zone.bonus', 0.3, { appliesTo: any('element:fxfire') }),
          mod('zone.bonus', 0.2, { appliesTo: any('liberation') }),
          mod('zone.bonus', 0.1),
          mod('zone.bonus', 0.9, { appliesTo: any('basic') }), // other skill type: ignored
        ],
      }),
    );
    close(zoneValue(r, 'bonus'), 1.6);
  });
});

describe('F07 amplify zone', () => {
  it('F07 amplify = 1 + sum, can be negative, independent from the bonus zone', () => {
    const r = calc(input({ customModifiers: [mod('zone.amplify', 0.4), mod('zone.amplify', -0.1), mod('zone.bonus', 0.5)] }));
    close(zoneValue(r, 'amplify'), 1.3);
    close(zoneValue(r, 'bonus'), 1.5);
    close(r.steps[0]!.single.noCrit / calc(input({ customModifiers: [mod('zone.bonus', 0.5)] })).steps[0]!.single.noCrit, 1.3, 6);
  });
});

describe('F08 crit zone', () => {
  it('F08 defaults: crit rate 5%, crit damage 150%', () => {
    const r = calc();
    const s = r.steps[0]!;
    close(s.single.crit / s.single.noCrit, 1.5, 6);
    close(s.single.expected / s.single.noCrit, 1.025, 6);
  });

  it('F08 a crit multiplies by the crit damage (no extra +1); expected = 1 + rate x (damage - 1)', () => {
    const r = calc(input({ customModifiers: [mod('stat.critRate', 0.25), mod('stat.critDmg', 0.5)] }));
    const s = r.steps[0]!;
    close(s.single.crit / s.single.noCrit, 2.0, 6);
    close(s.single.expected / s.single.noCrit, 1.3, 6);
  });

  it('F08 crit rate above 100% is clamped with a warning', () => {
    const r = calc(input({ customModifiers: [mod('stat.critRate', 2)] }));
    close(r.steps[0]!.single.expected, r.steps[0]!.single.crit, 6);
    expect(r.warnings.some((w) => w.startsWith('F08'))).toBe(true);
  });
});

describe('F09 other zones (user-filled)', () => {
  it('F09 default is 1', () => {
    close(zoneValue(calc(), 'other'), 1);
  });

  it('F09 same-named entries add, different names multiply', () => {
    const r = calc(
      input({
        customModifiers: [
          mod('zone.other.a', 0.2, { group: 'A' }),
          mod('zone.other.a', 0.1, { group: 'A' }),
          mod('zone.other.b', -0.1, { group: 'B' }),
        ],
      }),
    );
    close(zoneValue(r, 'other'), 1.3 * 0.9);
  });
});

describe('F10 defence zone', () => {
  it('F10 defence zone = C / (C + E x k), C = 800 + 8 x attacker level, E = 792 + 8 x enemy level', () => {
    close(defenseZone(90, 90, 1), 1520 / 3032, 12);
    close(defenseZone(70, 80, 1), 1360 / (1360 + 1432), 12);
    close(zoneValue(calc(), 'def'), 1520 / 3032, 9);
  });

  it('F10 the equivalent form (100 + Lc) / ((100 + Lc) + (99 + Le) x k) gives the same value', () => {
    const lc = 77;
    const le = 83;
    close(defenseZone(lc, le, 1), (100 + lc) / (100 + lc + (99 + le)), 12);
  });
});

describe('F11 ignore-defence and defence-reduction', () => {
  it('F11 multiplicative (default): k = (1 - ignore) x (1 - reduce)', () => {
    const r = calc(input({ customModifiers: [mod('enemy.def.ignore', 0.2), mod('enemy.def.reduce', 0.3)] }));
    close(zoneValue(r, 'def'), defenseZone(90, 90, 0.8 * 0.7), 9);
  });

  it('F11 additive strategy by policy: k = 1 - ignore - reduce', () => {
    const r = calc(input({ customModifiers: [mod('enemy.def.ignore', 0.2), mod('enemy.def.reduce', 0.3)], policies: { defStrategy: 'additive' } }));
    close(zoneValue(r, 'def'), defenseZone(90, 90, 0.5), 9);
  });

  it('F11 both strategies agree when only one kind exists, and the conflict warning only shows when both exist', () => {
    for (const strategy of ['multiplicative', 'additive'] as const) {
      const r = calc(input({ customModifiers: [mod('enemy.def.reduce', 0.3)], policies: { defStrategy: strategy } }));
      close(zoneValue(r, 'def'), defenseZone(90, 90, 0.7), 9);
      expect(r.warnings.some((w) => w.startsWith('F11'))).toBe(false);
    }
    const both = calc(input({ customModifiers: [mod('enemy.def.ignore', 0.2), mod('enemy.def.reduce', 0.3)] }));
    expect(both.warnings.some((w) => w.startsWith('F11'))).toBe(true);
  });
});

describe('F12 defence coefficient is clamped, no ceiling above 100%', () => {
  it('F12 k is limited to >= 0 and produces a warning', () => {
    const r = calc(input({ customModifiers: [mod('enemy.def.ignore', 0.5), mod('enemy.def.reduce', 0.7)], policies: { defStrategy: 'additive' } }));
    expect(defenseCoefficient(0.5, 0.7, 'additive')).toMatchObject({ k: 0, clamped: true });
    close(zoneValue(r, 'def'), 1, 12);
    expect(r.warnings.some((w) => w.startsWith('F12'))).toBe(true);
  });

  it('F12 the defence zone never exceeds 1 for any k >= 0', () => {
    for (const k of [0, 0.01, 0.5, 1, 3]) expect(defenseZone(90, 90, k)).toBeLessThanOrEqual(1);
  });
});

describe('F13 enemy defence and level', () => {
  it('F13 enemy defence = 792 + 8 x level (high-level formula)', () => {
    expect(enemyDefense(90)).toBe(1512);
    expect(enemyDefense(50)).toBe(1192);
  });

  it('F13 low enemy levels carry a warning, high levels do not', () => {
    expect(calc(input({ enemy: { level: 10, res: { fxfire: 0 } } })).warnings.some((w) => w.startsWith('F13'))).toBe(true);
    expect(calc(input({ enemy: { level: 90, res: { fxfire: 0 } } })).warnings.some((w) => w.startsWith('F13'))).toBe(false);
  });
});

describe('F14 enemy resistance comes from user input', () => {
  it('F14 the entered base resistance of the action element is used (no built-in default)', () => {
    close(zoneValue(calc(input({ enemy: { level: 90, res: { fxfire: 0.4 } } })), 'res'), 0.6);
  });

  it('F14 a missing element resistance is a warning and counts as 0', () => {
    const r = calc(input({ enemy: { level: 90, res: {} } }));
    close(zoneValue(r, 'res'), 1);
    expect(r.issues.some((i) => i.code === 'enemy.res-missing')).toBe(true);
  });
});

describe('F15 resistance zone, regular segments', () => {
  it('F15 0 <= RES < 0.8: 1 - RES', () => {
    close(resistanceZone(0.1), 0.9, 12);
    close(resistanceZone(0), 1, 12);
  });

  it('F15 RES < 0: 1 - RES / 2', () => {
    close(resistanceZone(-0.2), 1.1, 12);
  });

  it('F15 effective RES = base - reduction - ignore', () => {
    // 0.1 - 0.2 - 0.1 = -0.2 -> 1.1
    const r = calc(input({ enemy: { level: 90, res: { fxfire: 0.1 } }, customModifiers: [mod('enemy.res.reduce', 0.2), mod('enemy.res.ignore', 0.1)] }));
    close(zoneValue(r, 'res'), 1.1, 9);
  });
});

describe('F16 resistance zone, high segment', () => {
  it('F16 RES >= 0.8: 1 / (1 + 5 x RES), continuous at 0.8', () => {
    close(resistanceZone(0.8), 0.2, 12);
    close(resistanceZone(0.9), 1 / 5.5, 12);
    close(resistanceZone(0.7999999), resistanceZone(0.8), 5);
  });

  it('F16 warns from 80% upwards only', () => {
    const at = (res: number) => calc(input({ enemy: { level: 90, res: { fxfire: res } } })).warnings.some((w) => w.startsWith('F16'));
    expect(at(0.8)).toBe(true);
    expect(at(0.79)).toBe(false);
  });
});

describe('F17 attacker level in the defence zone', () => {
  it('F17 uses the character level, not the skill level', () => {
    const lowChar = calc(input({ main: member({ level: 80 }) }));
    const sameChar = calc(input({}, { action: { id: 'a', skillId: 'fx.hero.s1', skillLevel: 5 } }));
    close(zoneValue(lowChar, 'def'), defenseZone(80, 90, 1), 9);
    close(zoneValue(sameChar, 'def'), zoneValue(calc(), 'def'), 12); // skill level 5 vs 10: same def zone
  });
});

describe('Appendix C worked example (M1 clause 2)', () => {
  it('total ATK 2600, mv 200%, bonus 60%, crit damage 250%, levels 90/90, enemy RES 10% => 9385 +/- 1', () => {
    // ATK = 2000 (character) + 600 (weapon); mv 2.0 at skill level 10; crit damage 1.5 + 1.0 = 2.5
    const r = calc(
      input({
        customModifiers: [mod('zone.bonus', 0.6), mod('stat.critDmg', 1.0)],
        enemy: { level: 90, res: { fxfire: 0.1 } },
      }),
    );
    expect(Math.abs(r.steps[0]!.single.crit - 9385)).toBeLessThanOrEqual(1);
    close(r.steps[0]!.single.crit, 9384.7, 0); // 9384.7 +/- 0.5
  });
});

describe('F05 flat damage is not implemented', () => {
  it('F05 flatDamage defaults to 0 in data and never enters a zone', async () => {
    const { characterRecordSchema } = await import('../../src/schema/validate');
    const raw = JSON.parse(JSON.stringify(hero())) as Record<string, unknown>;
    const s = (raw.skills as Record<string, unknown>[])[0]!;
    delete s.flatDamage;
    const parsed = characterRecordSchema.parse(raw);
    expect(parsed.skills[0]!.flatDamage).toBe(0);

    const plain = calc();
    const withFlat = calc(input(), gameData([hero({ skills: [skill({ id: 'fx.hero.s1', flatDamage: 9999 })] })]));
    expect(withFlat.steps[0]!.single.expected).toBe(plain.steps[0]!.single.expected);
    expect(plain.steps[0]!.zones.map((z) => z.key).some((k) => /flat/i.test(k))).toBe(false);
  });
});

describe('F19 skill type attribution', () => {
  const reclassified = hero({ skills: [skill({ id: 'fx.hero.s1', nameType: 'heavy', dmgType: 'liberation' })] });
  const mods = [mod('zone.bonus', 0.3, { appliesTo: any('liberation') }), mod('zone.bonus', 0.2, { appliesTo: any('heavy') })];

  it('F19 by default only settlement type + element match; the UI name type does not', () => {
    const r = calc(input({ customModifiers: mods }), gameData([reclassified]));
    close(zoneValue(r, 'bonus'), 1.3);
    expect(r.warnings.some((w) => w.startsWith('F19'))).toBe(true);
  });

  it('F19 the opt-in switch also matches the original name type', () => {
    const r = calc(input({ customModifiers: mods }), gameData([reclassified]), { matchNameType: true });
    close(zoneValue(r, 'bonus'), 1.5);
  });
});

describe('F22 / F23 echo sets and cost (inputs)', () => {
  const sets = {
    'fx.set': {
      id: 'fx.set',
      name: 'Fixture Set',
      pieces: { 2: [mod('zone.bonus', 0.1)], 5: [mod('zone.bonus', 0.2)], 3: [mod('zone.bonus', 0.4)] },
      provenance: hero().provenance,
    },
  };
  const echo = (name: string, cost: 1 | 3 | 4 = 1) => ({ setId: 'fx.set', cost, echoName: name, mainStats: [], subStats: [] });

  it('F22 piece thresholds are generic, and same-named echoes count once', () => {
    const data = { ...gameData(), echoSets: sets };
    const bonus = (names: string[]) => zoneValue(calc(input({ main: member({ echoes: names.map((n) => echo(n)) }) }), data), 'bonus');
    close(bonus(['a']), 1);
    close(bonus(['a', 'a']), 1); // duplicates count once
    close(bonus(['a', 'b']), 1.1);
    close(bonus(['a', 'b', 'c']), 1.5); // 2 and 3 piece effects
    close(bonus(['a', 'b', 'c', 'd', 'e']), 1.7); // 2, 3 and 5
  });

  it('F23 total cost above 12 only warns', () => {
    const r = calc(input({ main: member({ echoes: [echo('a', 4), echo('b', 4), echo('c', 4), echo('d', 3)] }) }), { ...gameData(), echoSets: sets });
    expect(r.ok).toBe(true);
    expect(r.issues.some((i) => i.code === 'F23')).toBe(true);
  });
});

describe('teammates', () => {
  it('only toggled teammate buffs apply, and only when the step enables them', () => {
    const mate = hero({
      id: 'fx.mate',
      passives: [mod('zone.bonus', 0.5), mod('zone.amplify', 0.25, { toggle: 'mate.buff' })],
    });
    const data = gameData([hero(), mate]);
    const base = input({ teammates: [member({ characterId: 'fx.mate' })] });
    const off = calc(base, data);
    close(zoneValue(off, 'bonus'), 1); // un-toggled teammate passive is not a team buff
    close(zoneValue(off, 'amplify'), 1);
    const on = calc(input({ teammates: [member({ characterId: 'fx.mate' })] }, { toggles: ['mate.buff'] }), data);
    close(zoneValue(on, 'amplify'), 1.25);
  });
});

describe('F26 vulnerable zone (target damage-taken increase)', () => {
  it('F26 default is 1', () => {
    close(zoneValue(calc(), 'vulnerable'), 1);
  });

  it('F26 entries add inside the zone', () => {
    const r = calc(input({ customModifiers: [mod('zone.vulnerable', 0.2), mod('zone.vulnerable', 0.1)] }));
    close(zoneValue(r, 'vulnerable'), 1.3);
  });

  it('F26 multiplies into damage and stays separate from the bonus zone', () => {
    const r = calc(input({ customModifiers: [mod('zone.vulnerable', 0.25)] }));
    close(r.steps[0]!.single.expected, calc().steps[0]!.single.expected * 1.25, 6);
    close(zoneValue(r, 'bonus'), 1);
  });
});

describe('F27 final damage zone', () => {
  it('F27 default is 1', () => {
    close(zoneValue(calc(), 'final'), 1);
  });

  it('F27 entries add inside the zone', () => {
    const r = calc(input({ customModifiers: [mod('zone.final', 0.12), mod('zone.final', 0.08)] }));
    close(zoneValue(r, 'final'), 1.2);
  });

  it('F27 sits after the crit zone, so it scales all three modes alike', () => {
    const r = calc(input({ customModifiers: [mod('zone.final', 0.5)] }));
    const plain = calc();
    for (const mode of ['noCrit', 'crit', 'expected'] as const) {
      close(r.steps[0]!.single[mode], plain.steps[0]!.single[mode] * 1.5, 6);
    }
  });
});
