// 层数阈值：修饰器在另一条修饰器的生效层数达到 N 时才计入。
// 无 stacks 字段按 1 层（与 stackCount 一致）；找不到 id 按 0 层。
import { describe, expect, it } from 'vitest';
import { evaluate, matchCondition } from '../../src/engine';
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

  it('reads constructor and toString as missing ids, not prototype functions', () => {
    const ctx = { panel: {}, party: [], stacks: {} };
    expect(matchCondition({ kind: 'stacksAtLeast', modifierId: 'constructor', count: 0 }, ctx)).toBe(true);
    expect(matchCondition({ kind: 'stacksAtLeast', modifierId: 'toString', count: 1 }, ctx)).toBe(false);
    const bonus = mod('toy.up', 0.5);
    bonus.condition = { kind: 'stacksAtLeast', modifierId: 'constructor', count: 1 };
    const input = toyInput();
    input.customModifiers = [bonus];
    const r = evaluate(gated, toyData(), input);
    expect(r.steps[0]!.inactive[0]!.reason).toBe('层数 constructor 0 < 1');
  });

  it('drops a dependent when its stack source fails its own condition', () => {
    const source = mod('toy.up', 0, { stacks: { max: 5, default: 5 } });
    source.id = 'fx.src';
    source.condition = { kind: 'statAtLeast', stat: 'power', value: 1000 };
    const dep = mod('toy.up', 0.5);
    dep.condition = { kind: 'stacksAtLeast', modifierId: 'fx.src', count: 1 };
    const row = toyInput();
    row.customModifiers = [source, dep];
    const r = evaluate(gated, toyData(), row);
    expect(r.steps[0]!.zones.find((z) => z.key === 'up')!.value).toBeCloseTo(1, 12);
    expect(r.steps[0]!.inactive.map((x) => x.modifierId).sort()).toEqual([dep.id, source.id].sort());
  });

  it('keeps a self-threshold and a mutual cycle that the seed can satisfy', () => {
    const self = mod('toy.up', 0.2, { stacks: { max: 5, default: 4 } });
    self.id = 'fx.self';
    self.condition = { kind: 'stacksAtLeast', modifierId: 'fx.self', count: 3 };
    const a = mod('toy.up', 0.1, { stacks: { max: 2, default: 2 } });
    a.id = 'fx.a';
    a.condition = { kind: 'stacksAtLeast', modifierId: 'fx.b', count: 1 };
    const b = mod('toy.up', 0.1, { stacks: { max: 2, default: 2 } });
    b.id = 'fx.b';
    b.condition = { kind: 'stacksAtLeast', modifierId: 'fx.a', count: 1 };
    const row = toyInput();
    row.customModifiers = [self, a, b];
    const r = evaluate(gated, toyData(), row);
    expect(r.steps[0]!.inactive).toEqual([]);
    // 0.2×4 stacks + 0.1×2 + 0.1×2, on top of the zone's 1.
    expect(r.steps[0]!.zones.find((z) => z.key === 'up')!.value).toBeCloseTo(2.2, 12);
  });

  it('ignores a toggled-off source and lets the later duplicate id win', () => {
    const source = mod('toy.up', 0, { toggle: 'src-on', stacks: { max: 4, default: 4 } });
    source.id = 'fx.src';
    const dep = mod('toy.up', 0.5);
    dep.condition = { kind: 'stacksAtLeast', modifierId: 'fx.src', count: 1 };
    const off = toyInput();
    off.customModifiers = [source, dep];
    expect(evaluate(gated, toyData(), off).steps[0]!.zones.find((z) => z.key === 'up')!.value).toBeCloseTo(1, 12);
    off.rotation.steps[0]!.toggles = ['src-on'];
    expect(evaluate(gated, toyData(), off).steps[0]!.zones.find((z) => z.key === 'up')!.value).toBeCloseTo(1.5, 12);

    const early = mod('toy.up', 0, { stacks: { max: 10, default: 1 } });
    early.id = 'fx.dup';
    const late = mod('toy.up', 0, { stacks: { max: 10, default: 5 } });
    late.id = 'fx.dup';
    const gate = mod('toy.up', 0.2);
    gate.condition = { kind: 'stacksAtLeast', modifierId: 'fx.dup', count: 4 };
    const dup = toyInput();
    dup.customModifiers = [early, late, gate];
    expect(evaluate(gated, toyData(), dup).steps[0]!.inactive).toEqual([]);
  });

  it('accepts count 0 and 99, and rejects 100, 1.5 and an unknown field', () => {
    const zero = mod('zone.bonus', 0.1);
    zero.condition = { kind: 'stacksAtLeast', modifierId: 'fx.none', count: 0 };
    expect(modifierSchema.safeParse(zero).success).toBe(true);
    const top = mod('zone.bonus', 0.1);
    top.condition = { kind: 'stacksAtLeast', modifierId: 'fx.none', count: 99 };
    expect(modifierSchema.safeParse(top).success).toBe(true);
    const over = mod('zone.bonus', 0.1);
    over.condition = { kind: 'stacksAtLeast', modifierId: 'fx.none', count: 100 };
    expect(modifierSchema.safeParse(over).success).toBe(false);
    const frac = mod('zone.bonus', 0.1);
    frac.condition = { kind: 'stacksAtLeast', modifierId: 'fx.none', count: 1.5 };
    expect(modifierSchema.safeParse(frac).success).toBe(false);
    const extra = mod('zone.bonus', 0.1);
    extra.condition = { kind: 'stacksAtLeast', modifierId: 'fx.none', count: 1, extra: true } as typeof zero.condition;
    expect(modifierSchema.safeParse(extra).success).toBe(false);

    const row = toyInput();
    const open = mod('toy.up', 0.25);
    open.condition = { kind: 'stacksAtLeast', modifierId: 'fx.none', count: 0 };
    row.customModifiers = [open];
    expect(evaluate(gated, toyData(), row).steps[0]!.zones.find((z) => z.key === 'up')!.value).toBeCloseTo(1.25, 12);
  });
});
