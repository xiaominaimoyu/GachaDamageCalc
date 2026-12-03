// 层数阈值：修饰器在另一条修饰器的生效层数达到 N 时才计入。
// 无 stacks 字段按 1 层（与 stackCount 一致）；找不到 id 按 0 层。
import { describe, expect, it } from 'vitest';
import { evaluate } from '../../src/engine';
import type { GamePlugin } from '../../src/engine';
import { modifierSchema } from '../../src/schema/validate';
import { gameData, hero, input, mod, prov } from '../helpers/builders';
import { calc, zoneValue } from '../helpers/calc';
import { toyData, toyPlugin } from '../toy/toyPlugin';
import type { CalcInput } from '../../src/schema/types';

const gated: GamePlugin = { ...toyPlugin, panelSnapshot: () => ({ power: 100 }) };

function toyInput(): CalcInput {
  return {
    gameId: 'toy',
    dataVersion: 'toy-0',
    main: { characterId: 'toy.knight', level: 1, chain: 0, weaponId: 'none', weaponLevel: 1, refine: 1, echoes: [] },
    teammates: [],
    enemy: { level: 1, res: {} },
    rotation: { name: 't', steps: [{ action: { id: 'a', skillId: 'toy.knight.slash', hitLabel: 'h', skillLevel: 1 }, count: 1, toggles: [] }] },
    customModifiers: [],
  };
}

describe('stacksAtLeast condition', () => {
  it('accepts the new kind and still accepts a modifier without it', () => {
    const bare = mod('zone.bonus', 0.1);
    expect(modifierSchema.safeParse(bare).success).toBe(true);
    const gatedMod = mod('zone.bonus', 0.1);
    gatedMod.condition = { kind: 'stacksAtLeast', modifierId: 'fx.stacks', count: 3 };
    expect(modifierSchema.safeParse(gatedMod).success).toBe(true);
    const bad = mod('zone.bonus', 0.1);
    bad.condition = { kind: 'stacksAtLeast', modifierId: '', count: -1 } as typeof gatedMod.condition;
    expect(modifierSchema.safeParse(bad).success).toBe(false);
  });

  it('stays inactive below the stack count and applies at the threshold', () => {
    const source = mod('toy.up', 0, { stacks: { max: 10, default: 2 } });
    source.id = 'fx.stacks';
    const bonus = mod('toy.up', 0.5);
    bonus.condition = { kind: 'stacksAtLeast', modifierId: 'fx.stacks', count: 3 };
    const input = toyInput();
    input.customModifiers = [source, bonus];
    const low = evaluate(gated, toyData(), input);
    expect(low.steps[0]!.zones.find((z) => z.key === 'up')!.value).toBeCloseTo(1, 12);
    expect(low.steps[0]!.inactive.map((x) => x.modifierId)).toEqual([bonus.id]);
    expect(low.steps[0]!.inactive[0]!.reason).toContain('fx.stacks');

    source.stacks = { max: 10, default: 3 };
    const high = evaluate(gated, toyData(), input);
    expect(high.steps[0]!.zones.find((z) => z.key === 'up')!.value).toBeCloseTo(1.5, 12);
    expect(high.steps[0]!.inactive).toEqual([]);
  });

  it('counts a modifier without a stacks field as 1 and a missing id as 0', () => {
    const plain = mod('toy.up', 0);
    plain.id = 'fx.plain';
    const needOne = mod('toy.up', 0.5);
    needOne.condition = { kind: 'stacksAtLeast', modifierId: 'fx.plain', count: 1 };
    const needMissing = mod('toy.up', 0.5);
    needMissing.condition = { kind: 'stacksAtLeast', modifierId: 'fx.missing', count: 1 };
    const input = toyInput();
    input.customModifiers = [plain, needOne, needMissing];
    const r = evaluate(gated, toyData(), input);
    expect(r.steps[0]!.inactive.map((x) => x.modifierId)).toEqual([needMissing.id]);
    expect(r.steps[0]!.zones.find((z) => z.key === 'up')!.value).toBeCloseTo(1.5, 12);
  });

  it('treats a stacks policy above max as the max, and a missing policy as the default', () => {
    const source = {
      id: 'fx.stacks',
      label: '层数',
      target: 'stat.atkPct',
      op: 'add' as const,
      value: 0,
      appliesTo: 'always' as const,
      stacks: { max: 4, default: 0 },
      provenance: prov,
    };
    const bonus = mod('zone.bonus', 0.2);
    bonus.condition = { kind: 'stacksAtLeast', modifierId: 'fx.stacks', count: 4 };
    const data = gameData([hero({ passives: [source] })]);
    const atMax = calc(input({ customModifiers: [bonus], policies: { 'stacks:fx.stacks': 99 } }), data);
    expect(zoneValue(atMax, 'bonus')).toBeCloseTo(1.2, 12);
    const unmet = calc(input({ customModifiers: [bonus] }), data);
    expect(zoneValue(unmet, 'bonus')).toBe(1);
    expect(unmet.steps[0]!.inactive).toHaveLength(1);
  });

  it('leaves a calculation without the condition unchanged', () => {
    const plain = calc();
    const withPolicy = calc(input({ policies: { 'stacks:fx.stacks': 3 } }));
    expect(withPolicy.totalExpected).toBeCloseTo(plain.totalExpected, 9);
    expect(plain.steps[0]!.inactive).toEqual([]);
  });
});
