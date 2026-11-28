// Panel self-check (M2): rebuild the out-of-combat panels of the three characters from
// white values, echoes, weapon passives and nodes, and show where each residual comes
// from. Panel readings are the owner's own 3.8 screenshots.
import { beforeAll, describe, expect, it } from 'vitest';
import { matchTags } from '../../src/engine';
import { panelStat } from '../../src/games/wuwa/formulas';
import { wuwaPlugin } from '../../src/games/wuwa/plugin';
import { TOGGLES, hsinMember, jinhsiInput, jinhsiMember, jinhsiStep4Defaults, shorekeeperMember } from '../../src/games/wuwa/scenario';
import { collectWuwaModifiers } from '../../src/games/wuwa/stats';
import type { CalcInput, GameData, Modifier, PartyMember } from '../../src/schema/types';

let data: GameData;
beforeAll(async () => {
  data = await wuwaPlugin.loadData();
});

/** Modifiers of `member` as main, with the given combat toggles (none = out-of-combat panel). */
function mods(member: PartyMember, toggles: string[] = []): Modifier[] {
  const i: CalcInput = {
    gameId: 'wuwa', dataVersion: 'v', main: member, teammates: [], enemy: { level: 90, res: {} },
    rotation: { name: 'panel', steps: [] }, customModifiers: [],
  };
  return collectWuwaModifiers(i, data).filter((m) => m.toggle === undefined || toggles.includes(m.toggle));
}
const sum = (list: Modifier[], target: string, tags: string[] = [], exclude: string[] = []) =>
  list
    .filter((m) => m.target === target && !exclude.includes(m.id) && matchTags(m.appliesTo, new Set(tags)))
    .reduce((a, m) => a + m.value * (m.stacks ? m.stacks.default : 1), 0);
const white = (id: string, stat: 'hp' | 'atk' | 'def') => data.characters[id]!.baseStats[stat].points.find((p) => p.level === 90)!.value;
const wpnAtk = (id: string) => data.weapons[id]!.baseAtk.points.find((p) => p.level === 90)!.value;
const echoSum = (member: PartyMember, stat: string) =>
  member.echoes.flatMap((e) => [...e.mainStats, ...e.subStats]).filter((x) => x.stat === stat).reduce((a, x) => a + x.value, 0);

describe('今汐 panel (readings: ATK 2231, crit 97.4%, crit DMG 285.8%, spectro 34.0%, shown ATK 1112)', () => {
  const m = jinhsiMember();
  const W = () => white('char.jinhsi', 'atk') + wpnAtk('weapon.ages-of-harvest');

  it('W = 412 + 587.5 = 999.5', () => {
    expect(W()).toBe(999.5);
  });

  it('total ATK: 999.5 × (1 + 81.4% echoes + 12% node) + 300 ≈ 2231 (rounding ≤ 3)', () => {
    const pct = sum(mods(m), 'stat.atkPct', ['char:jinhsi']);
    const flat = sum(mods(m), 'stat.atkFlat');
    expect(pct).toBeCloseTo(0.934, 10);
    expect(flat).toBe(300);
    expect(Math.abs(panelStat(W(), pct, flat) - 2231)).toBeLessThan(3);
  });

  it('the ATK residual is the 12% node: without it the panel falls short by ≈ 999.5 × 12%', () => {
    const pctNoNode = sum(mods(m), 'stat.atkPct', ['char:jinhsi'], ['char.jinhsi.node.atk']);
    const shortfall = 2231 - panelStat(W(), pctNoNode, 300);
    expect(shortfall / W()).toBeCloseTo(0.12, 2);
  });

  it('shown ATK 1112 = 999.5 × 81.4% + 300 (≈ 1113.6); a white value of 1119 does not fit (≈ 1210.9)', () => {
    const echoPct = echoSum(m, 'atkPct');
    expect(Math.abs(W() * echoPct + 300 - 1112)).toBeLessThan(2);
    expect(Math.abs(1119 * echoPct + 300 - 1112)).toBeGreaterThan(90);
  });

  it('crit 97.4% = 5 base + 24.3 weapon + 60.1 echoes + 8 node; without the node 89.4%', () => {
    expect(0.05 + sum(mods(m), 'stat.critRate')).toBeCloseTo(0.974, 10);
    expect(echoSum(m, 'critRate')).toBeCloseTo(0.601, 10);
    expect(0.05 + sum(mods(m), 'stat.critRate', [], ['char.jinhsi.node.crit'])).toBeCloseTo(0.894, 10);
    expect(1.5 + sum(mods(m), 'stat.critDmg')).toBeCloseTo(2.858, 10);
  });

  it('HP 19105 and DEF 1482 rebuild from the derived white values', () => {
    expect(panelStat(white('char.jinhsi', 'hp'), 0, sum(mods(m), 'stat.hpFlat'))).toBe(19105);
    expect(Math.abs(panelStat(white('char.jinhsi', 'def'), echoSum(m, 'defPct'), 40) - 1482)).toBeLessThan(2);
  });

  it('panel spectro 34% = weapon 24% + 10% non-weapon part; other elements 24% (weapon only)', () => {
    const panel = mods(m);
    expect(sum(panel, 'zone.bonus', ['element:spectro'])).toBeCloseTo(0.34, 10);
    expect(sum(panel, 'zone.bonus', ['element:glacio'])).toBeCloseTo(0.24, 10);
    // the 10% on the panel is a panel-reading record, not the 2-piece set effect
    const tenPct = panel.filter((x) => x.target === 'zone.bonus' && x.value === 0.1 && matchTags(x.appliesTo, new Set(['element:spectro'])));
    expect(tenPct.map((x) => x.id)).toEqual(['char.jinhsi.panel-spectro']);
    expect(panel.some((x) => x.id === 'echoset.fuxing-qu-an.2pc')).toBe(false);
    expect(sum(panel, 'zone.bonus', ['skill'])).toBeCloseTo(0.24 + 0.296, 10);
  });

  it('combat spectro P44 (default) = 34% + 浮星祛暗 2-piece 10% = 44%; 沐光 is not added again', () => {
    const p44 = mods(m, [TOGGLES.fuxing2pc]);
    expect(sum(p44, 'zone.bonus', ['element:spectro'])).toBeCloseTo(0.44, 10);
    expect(p44.some((x) => x.id === 'char.jinhsi.inherent.muguang')).toBe(false);
    const ids = jinhsiInput('v', jinhsiStep4Defaults()).rotation.steps[0]!.toggles;
    expect(ids).toContain(TOGGLES.fuxing2pc);
    expect(ids).not.toContain(TOGGLES.muguangOffPanel);
  });

  it('combat spectro P54 = 34% (= 24% + 2-piece 10%) + 沐光 20% = 54%; the 2-piece is not added twice', () => {
    const p54 = mods(m, [TOGGLES.muguangOffPanel]);
    expect(sum(p54, 'zone.bonus', ['element:spectro'])).toBeCloseTo(0.54, 10);
    expect(p54.some((x) => x.id === 'echoset.fuxing-qu-an.2pc')).toBe(false);
  });

  it('浮星祛暗 5-piece +30% is a separate combat switch on top of either preset (74% / 84%), never part of the 34% panel', () => {
    expect(new Set(m.echoes.map((e) => e.echoName)).size).toBe(5);
    expect(mods(m).some((x) => x.id === 'echoset.fuxing-qu-an.5pc')).toBe(false);
    expect(sum(mods(m, [TOGGLES.fuxing2pc, TOGGLES.fuxing5pc]), 'zone.bonus', ['element:spectro'])).toBeCloseTo(0.74, 10);
    expect(sum(mods(m, [TOGGLES.muguangOffPanel, TOGGLES.fuxing5pc]), 'zone.bonus', ['element:spectro'])).toBeCloseTo(0.84, 10);
    const t = jinhsiInput('v', jinhsiStep4Defaults()).rotation.steps[0]!.toggles;
    expect(t).toContain(TOGGLES.fuxing5pc);
  });

  it('skill / heavy / liberation bonuses equal the shown column (29.6 / 6.4 / 20.7)', () => {
    expect(echoSum(m, 'bonus:skill')).toBeCloseTo(0.296, 10);
    expect(echoSum(m, 'bonus:heavy')).toBeCloseTo(0.064, 10);
    expect(echoSum(m, 'bonus:liberation')).toBeCloseTo(0.207, 10);
  });
});

describe('守岸人 panel (readings: HP 51024, shown HP 30304, healing 22.0%, ER 261.4%)', () => {
  const m = shorekeeperMember();
  const B = () => white('char.shorekeeper', 'hp');

  it('shown HP 30304 = white × 143.1% echoes + 6400 flat', () => {
    expect(echoSum(m, 'hpPct')).toBeCloseTo(1.431, 10);
    expect(echoSum(m, 'hpFlat')).toBe(6400);
    expect(Math.abs(B() * 1.431 + 6400 - 30304)).toBeLessThan(2);
  });

  it('total HP 51024 = white × (1 + 143.1% + weapon 12% + node 12%) + 6400 (within 0.05%)', () => {
    const pct = sum(mods(m), 'stat.hpPct');
    expect(pct).toBeCloseTo(1.431 + 0.12 + 0.12, 10);
    expect(Math.abs(panelStat(B(), pct, 6400) / 51024 - 1)).toBeLessThan(0.0005);
  });

  it('the HP residual beyond the weapon is the 12% node', () => {
    const noNode = sum(mods(m), 'stat.hpPct', [], ['char.shorekeeper.node.hp']);
    expect((51024 - panelStat(B(), noNode, 6400)) / B()).toBeCloseTo(0.12, 2);
  });

  it('healing 22.0% = node 12% + 隐世回光 2-piece 10%; ER 261.4% = 100 + weapon 77 + echoes 84.4', () => {
    expect(sum(mods(m), 'stat.healingBonus')).toBeCloseTo(0.22, 10);
    expect(1 + sum(mods(m), 'stat.energyRegen')).toBeCloseTo(2.614, 10);
  });

  it('ATK 1144 and DEF 1248 rebuild from the derived white values', () => {
    const W = white('char.shorekeeper', 'atk') + wpnAtk('weapon.stellar-symphony');
    expect(Math.abs(panelStat(W, sum(mods(m), 'stat.atkPct'), sum(mods(m), 'stat.atkFlat')) - 1144)).toBeLessThan(2);
    expect(Math.abs(panelStat(white('char.shorekeeper', 'def'), echoSum(m, 'defPct'), 60) - 1248)).toBeLessThan(2);
  });
});

describe('心 panel (readings: ATK 2346, shown ATK 1172, crit 70.9%, electro 52%)', () => {
  const m = hsinMember();
  const W = () => white('char.hsin', 'atk') + wpnAtk('weapon.blooming-jadehaven');

  it('crit 70.9% = 5 + 24.3 weapon + 33.6 echoes + 8 node', () => {
    expect(echoSum(m, 'critRate')).toBeCloseTo(0.336, 10);
    expect(0.05 + sum(mods(m), 'stat.critRate')).toBeCloseTo(0.709, 10);
    expect(0.05 + sum(mods(m), 'stat.critRate', [], ['char.hsin.node.crit'])).toBeCloseTo(0.629, 10);
  });

  it('ATK 2346 = W × (1 + 74.6% + 12% node) + 390 and shown 1172 = W × 74.6% + 390', () => {
    const pct = sum(mods(m), 'stat.atkPct', ['char:hsin']);
    expect(pct).toBeCloseTo(0.866, 10);
    expect(Math.abs(panelStat(W(), pct, 390) - 2346)).toBeLessThan(2);
    expect(Math.abs(W() * 0.746 + 390 - 1172)).toBeLessThan(2);
  });

  it('electro 52% = echo main 30% + 衔梦照世之心 2-piece 10% + weapon 12%', () => {
    expect(sum(mods(m), 'zone.bonus', ['element:electro'])).toBeCloseTo(0.52, 10);
  });

  it('HP white value is 10300 = panel total 16754 − shown 6454', () => {
    expect(white('char.hsin', 'hp')).toBe(16754 - 6454);
    expect(white('char.hsin', 'hp')).toBe(10300);
  });
});
