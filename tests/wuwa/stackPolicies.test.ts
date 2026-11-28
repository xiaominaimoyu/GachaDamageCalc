// Plugin behaviour added in M2: `stacks:<id>` policies, extra recorded stat keys,
// and the shape of the ready-made scenario inputs. Fixtures are fictional.
import { describe, expect, it } from 'vitest';
import { wuwaPlugin } from '../../src/games/wuwa/plugin';
import { applyStackPolicies, collectWuwaModifiers, isKnownStat, statModifier, validateWuwaInput } from '../../src/games/wuwa/stats';
import {
  ECHO_TOGGLES,
  FUXING_5PC_WINDOW_S,
  TOGGLES,
  hsinInput,
  hsinStep5Defaults,
  jinhsiInput,
  jinhsiStep2Defaults,
  jinhsiStep4Defaults,
  jinhsiStep4Rotation,
} from '../../src/games/wuwa/scenario';
import { calc, zoneValue } from '../helpers/calc';
import { gameData, hero, input, mod } from '../helpers/builders';

const stacked = (id: string, max: number, def: number) => ({ ...mod('zone.bonus', 0.1, { stacks: { max, default: def } }), id });

describe('stacks:<id> policies', () => {
  it('replace the default stack count of the named modifier only', () => {
    const a = stacked('a', 4, 4);
    const b = stacked('b', 4, 4);
    const out = applyStackPolicies([a, b], { 'stacks:a': 1 });
    expect(out[0]!.stacks).toEqual({ max: 4, default: 1 });
    expect(out[1]).toBe(b);
    expect(a.stacks).toEqual({ max: 4, default: 4 }); // input record is not mutated
  });

  it('ignore modifiers without stacks and non-number policy values', () => {
    const plain = { ...mod('zone.bonus', 0.1), id: 'p' };
    const a = stacked('a', 4, 4);
    expect(applyStackPolicies([plain, a], { 'stacks:p': 3, 'stacks:a': 'x' })).toEqual([plain, a]);
    expect(applyStackPolicies([a], undefined)).toEqual([a]);
  });

  it('change the evaluated zone value (0, 2 and clamped-to-max stacks)', () => {
    const h = hero({ passives: [stacked('fx.s', 3, 3)] });
    const data = gameData([h]);
    const bonus = (n?: number) =>
      zoneValue(calc(input(n === undefined ? {} : { policies: { 'stacks:fx.s': n } }), data), 'bonus');
    expect(bonus()).toBeCloseTo(1.3, 10);
    expect(bonus(0)).toBeCloseTo(1, 10);
    expect(bonus(2)).toBeCloseTo(1.2, 10);
    expect(bonus(9)).toBeCloseTo(1.3, 10);
  });

  it('are collected for teammates as well', () => {
    const mate = hero({ id: 'fx.mate', passives: [{ ...stacked('fx.team', 3, 3), toggle: 't' }] });
    const data = gameData([hero(), mate]);
    const i = input({
      teammates: [{ characterId: 'fx.mate', level: 90, chain: 0, weaponId: 'fx.weapon', weaponLevel: 90, refine: 1, echoes: [] }],
      policies: { 'stacks:fx.team': 1 },
    });
    expect(collectWuwaModifiers(i, data).find((m) => m.id === 'fx.team')?.stacks?.default).toBe(1);
  });

  it('are validated: negative or fractional is an error, unknown id or above max is a warning', () => {
    const data = gameData([hero({ passives: [stacked('fx.s', 3, 3)] })]);
    const codes = (policies: Record<string, number | string>) =>
      validateWuwaInput(input({ policies }), data).map((i) => `${i.level}:${i.code}`);
    expect(codes({ 'stacks:fx.s': -1 })).toContain('error:policy.stacks');
    expect(codes({ 'stacks:fx.s': 1.5 })).toContain('error:policy.stacks');
    expect(codes({ 'stacks:fx.s': 'two' })).toContain('error:policy.stacks');
    expect(codes({ 'stacks:nope': 1 })).toContain('warn:policy.stacks-unknown');
    expect(codes({ 'stacks:fx.s': 4 })).toContain('warn:policy.stacks-max');
    expect(codes({ 'stacks:fx.s': 2 })).toEqual([]);
  });
});

describe('recorded stat keys', () => {
  it('energyRegen and healingBonus are known stats that no damage zone reads', () => {
    expect(isKnownStat('energyRegen')).toBe(true);
    expect(isKnownStat('healingBonus')).toBe(true);
    expect(statModifier('x', 'x', 'energyRegen', 0.1)?.target).toBe('stat.energyRegen');
    expect(statModifier('x', 'x', 'healingBonus', 0.1)?.target).toBe('stat.healingBonus');
  });
});

describe('scenario presets', () => {
  it('step 4 defaults: unison 3 stacks as an independent multiplier, 守岸人 outro on, 50 韶光', () => {
    const o = jinhsiStep4Defaults();
    expect(o.unisonStacks).toBe(3);
    expect(o.unisonZone).toBe('final');
    expect(o.shorekeeperOutro).toBe(true);
    expect(o.hsinOutro).toBe(true);
    expect(o.shaoguang).toBe(50);
    expect(o.spectroPreset).toBe('P44');
    expect(o.jueSkill).toBe(true);
    expect(o.fuxing5pc).toBe(true);
    expect(o.fuxing5pcWindow).toBe(FUXING_5PC_WINDOW_S);
    expect(FUXING_5PC_WINDOW_S).toBe(15);
    const i = jinhsiInput('v', o);
    const t = i.rotation.steps[0]!.toggles;
    expect(t).toContain(TOGGLES.shorekeeperOutro);
    expect(t).toContain(TOGGLES.hsinUnison);
    expect(t).not.toContain(TOGGLES.hsinUnisonAmplify);
    expect(t).toContain(TOGGLES.jinhsiS5Mul);
    expect(t).toContain(TOGGLES.fuxing2pc);
    expect(t).not.toContain(TOGGLES.muguangOffPanel);
    expect(t).toContain(ECHO_TOGGLES.jueSkill);
    expect(t).toContain(TOGGLES.fuxing5pc);
    expect(i.customModifiers.map((m) => m.id)).toEqual(['echo.jue.skill']);
    expect(i.policies?.['stacks:char.hsin.unison']).toBe(3);
    expect(i.policies?.['stacks:char.jinhsi.shaoguang']).toBe(50);
    expect(i.policies?.['stacks:char.jinhsi.s6.shaoguang']).toBe(50);
    expect(i.policies?.['window:echoset.fuxing-qu-an.5pc']).toBe(15);
  });

  it('unison stacks come from the input, are not fixed at 2, and can move to the amplify zone', () => {
    for (const n of [0, 1, 2, 3]) {
      const i = jinhsiInput('v', { ...jinhsiStep4Defaults(), unisonStacks: n });
      expect(i.policies?.['stacks:char.hsin.unison']).toBe(n);
      expect(i.rotation.steps[0]!.toggles.includes(TOGGLES.hsinUnison)).toBe(n > 0);
    }
    const amp = jinhsiInput('v', { ...jinhsiStep4Defaults(), unisonZone: 'amplify' }).rotation.steps[0]!.toggles;
    expect(amp).toContain(TOGGLES.hsinUnisonAmplify);
    expect(amp).not.toContain(TOGGLES.hsinUnison);
  });

  it('step 2 defaults: no unison, no 心 outro, outer realm; 5-piece and 角 off (unconfirmed)', () => {
    const o = jinhsiStep2Defaults();
    expect(o.fuxing5pc).toBe(false);
    expect(o.jueSkill).toBe(false);
    const t = jinhsiInput('v', o).rotation.steps[0]!.toggles;
    expect(t).not.toContain(TOGGLES.hsinUnison);
    expect(t).not.toContain(TOGGLES.hsinOutro);
    expect(t).not.toContain(TOGGLES.realmFinal);
    expect(t).not.toContain(TOGGLES.fuxing5pc);
    expect(t).not.toContain(ECHO_TOGGLES.jueSkill);
    expect(t).toContain(TOGGLES.shorekeeperOutro);
    expect(t).toContain(TOGGLES.shorekeeperS2);
    // the switches can still be turned on
    const on = jinhsiInput('v', { ...o, fuxing5pc: true, jueSkill: true }).rotation.steps[0]!.toggles;
    expect(on).toEqual(expect.arrayContaining([TOGGLES.fuxing5pc, ECHO_TOGGLES.jueSkill]));
  });

  it('combat spectro presets: P44 adds the 2-piece toggle, P54 adds the off-panel 沐光 toggle instead', () => {
    const p54 = jinhsiInput('v', { ...jinhsiStep4Defaults(), spectroPreset: 'P54' }).rotation.steps[0]!.toggles;
    expect(p54).toContain(TOGGLES.muguangOffPanel);
    expect(p54).not.toContain(TOGGLES.fuxing2pc);
    const off = jinhsiInput('v', { ...jinhsiStep4Defaults(), jueSkill: false, fuxing5pc: false }).rotation.steps[0]!.toggles;
    expect(off).not.toContain(ECHO_TOGGLES.jueSkill);
    expect(off).not.toContain(TOGGLES.fuxing5pc);
  });

  it('S5 additive alternative swaps the toggle', () => {
    const t = jinhsiInput('v', { ...jinhsiStep4Defaults(), hit: 'liberation2', s5: 'add' }).rotation.steps[0]!.toggles;
    expect(t).toContain(TOGGLES.jinhsiS5Add);
    expect(t).not.toContain(TOGGLES.jinhsiS5Mul);
  });

  it('every 今汐 echo is entered in 浮星祛暗 (owner verbal statement t115u, not a screenshot)', () => {
    const sets = jinhsiInput('v', jinhsiStep4Defaults()).main.echoes.map((e) => e.setId);
    expect(new Set(sets)).toEqual(new Set(['echoset.fuxing-qu-an']));
    expect(new Set(jinhsiInput('v', jinhsiStep4Defaults()).main.echoes.map((e) => e.echoName)).size).toBe(5);
  });

  it('心 preset puts 心 as main and uses the electro resistance key', () => {
    const i = hsinInput('v', hsinStep5Defaults());
    expect(i.main.characterId).toBe('char.hsin');
    expect(i.enemy.res).toEqual({ electro: 0.1 });
    expect(i.rotation.steps[0]!.toggles).toContain(TOGGLES.shorekeeperOutro);
    expect(i.rotation.steps[0]!.toggles).not.toContain(TOGGLES.hsinXunliu);
    expect(i.customModifiers.map((m) => m.id)).toEqual(['echo.tianyan.first-slot', 'echo.tianyan.conditional']);
    const on = hsinInput('v', { ...hsinStep5Defaults(), xunliu: true, tianyanFirst: true, tianyanConditional: true }).rotation.steps[0]!.toggles;
    expect(on).toEqual(expect.arrayContaining([TOGGLES.hsinXunliu, ECHO_TOGGLES.tianyanFirst, ECHO_TOGGLES.tianyanConditional]));
  });

  it('the step-4 rotation is 6 × 熠日 then 炳星', () => {
    const r = jinhsiStep4Rotation('v').rotation.steps;
    expect(r.map((x) => [x.action.hitLabel, x.count])).toEqual([['yiri', 6], ['bingxing', 1]]);
  });

  it('validateWuwaInput warns when both P44 and P54 spectro toggles are on in one step', async () => {
    const data = await wuwaPlugin.loadData();
    const codes = (i: ReturnType<typeof jinhsiInput>) =>
      validateWuwaInput(i, data).filter((x) => x.code === 'spectro.preset-overlap').map((x) => x.level);
    expect(codes(jinhsiInput('v', jinhsiStep4Defaults()))).toEqual([]);
    expect(codes(jinhsiInput('v', { ...jinhsiStep4Defaults(), spectroPreset: 'P54' }))).toEqual([]);
    const both = jinhsiInput('v', jinhsiStep4Defaults());
    const step = both.rotation.steps[0]!;
    both.rotation = { ...both.rotation, steps: [{ ...step, toggles: [...step.toggles, TOGGLES.muguangOffPanel] }] };
    expect(codes(both)).toEqual(['warn']);
  });
});
