import { describe, expect, it } from 'vitest';
import { evaluate, matchTags, matchTarget, onePlusSum, product, stackCount } from '../../src/engine';
import type { GamePlugin } from '../../src/engine';
import { any, mod } from '../helpers/builders';
import { toyData, toyPlugin } from '../toy/toyPlugin';
import type { CalcInput } from '../../src/schema/types';

const baseInput = (): CalcInput => ({
  gameId: 'toy',
  dataVersion: 'toy-0',
  main: { characterId: 'toy.knight', level: 1, chain: 0, weaponId: 'none', weaponLevel: 1, refine: 1, echoes: [] },
  teammates: [],
  enemy: { level: 1, res: {} },
  rotation: { name: 't', steps: [{ action: { id: 'a', skillId: 'toy.knight.slash', hitLabel: 'h', skillLevel: 1 }, count: 1, toggles: [] }] },
  customModifiers: [],
});

describe('tag matching', () => {
  const tags = new Set(['a', 'b']);
  it('any / all / not / always', () => {
    expect(matchTags('always', tags)).toBe(true);
    expect(matchTags({ any: ['x', 'a'] }, tags)).toBe(true);
    expect(matchTags({ any: ['x'] }, tags)).toBe(false);
    expect(matchTags({ all: ['a', 'b'] }, tags)).toBe(true);
    expect(matchTags({ all: ['a', 'x'] }, tags)).toBe(false);
    expect(matchTags({ not: { any: ['a'] } }, tags)).toBe(false);
    expect(matchTags({ not: { all: ['a', 'x'] } }, tags)).toBe(true);
  });

  it('target patterns: exact and trailing wildcard', () => {
    expect(matchTarget('zone.bonus', 'zone.bonus')).toBe(true);
    expect(matchTarget('zone.bonus', 'zone.bonus2')).toBe(false);
    expect(matchTarget('enemy.def.*', 'enemy.def.ignore')).toBe(true);
    expect(matchTarget('enemy.def.*', 'enemy.res.ignore')).toBe(false);
  });
});

describe('zone combination', () => {
  it('onePlusSum: 1 + sum(add); set replaces the sum; mul multiplies', () => {
    expect(onePlusSum([mod('t', 0.2), mod('t', 0.3)])).toBeCloseTo(1.5, 12);
    expect(onePlusSum([mod('t', 0.2), mod('t', 2, { op: 'set' })])).toBe(2);
    expect(onePlusSum([mod('t', 0.5), mod('t', 1.2, { op: 'mul' })])).toBeCloseTo(1.8, 12);
    expect(onePlusSum([])).toBe(1);
  });

  it('product: same group adds, different groups (and ungrouped entries) multiply', () => {
    expect(product([mod('t', 0.1, { group: 'g' }), mod('t', 0.1, { group: 'g' }), mod('t', 0.5)])).toBeCloseTo(1.2 * 1.5, 12);
    expect(product([])).toBe(1);
  });

  it('stacks scale additive values (value x stacks), capped by max', () => {
    expect(onePlusSum([mod('t', 0.1, { stacks: { max: 3, default: 2 } })])).toBeCloseTo(1.2, 12);
    expect(stackCount(mod('t', 1, { stacks: { max: 3, default: 9 } }))).toBe(3);
    expect(stackCount(mod('t', 1))).toBe(1);
  });
});

describe('pipeline', () => {
  it('filters modifiers by toggle and by tags', () => {
    const data = toyData();
    const input = baseInput();
    input.customModifiers = [
      mod('toy.up', 0.5, { appliesTo: any('melee') }),
      mod('toy.up', 0.9, { appliesTo: any('ranged') }),
      mod('toy.up', 0.25, { toggle: 'on' }),
    ];
    expect(evaluate(toyPlugin, data, input).steps[0]!.zones.find((z) => z.key === 'up')!.value).toBeCloseTo(1.5, 12);
    input.rotation.steps[0]!.toggles = ['on'];
    expect(evaluate(toyPlugin, data, input).steps[0]!.zones.find((z) => z.key === 'up')!.value).toBeCloseTo(1.75, 12);
  });

  it('step-level temporary modifiers apply to that step only', () => {
    const input = baseInput();
    const step = input.rotation.steps[0]!;
    input.rotation.steps = [{ ...step, tempModifiers: [mod('toy.up', 1)] }, { ...step }];
    const r = evaluate(toyPlugin, toyData(), input);
    expect(r.steps[0]!.zones.find((z) => z.key === 'up')!.value).toBe(2);
    expect(r.steps[1]!.zones.find((z) => z.key === 'up')!.value).toBe(1);
  });

  it('enemy-side modifiers (enemy.extra) are collected', () => {
    const input = baseInput();
    input.enemy.extra = [mod('toy.armor', 100)];
    const r = evaluate(toyPlugin, toyData(), input);
    expect(r.steps[0]!.single.expected).toBeCloseTo(100 * 1.5 * 0.5, 9);
  });

  it('contributions are the marginal change of the zone value', () => {
    const input = baseInput();
    const a = mod('toy.up', 0.2);
    const b = mod('toy.up', 0.3);
    input.customModifiers = [a, b];
    const up = evaluate(toyPlugin, toyData(), input).steps[0]!.zones.find((z) => z.key === 'up')!;
    expect(up.contributions.map((c) => c.modifierId)).toEqual([a.id, b.id]);
    expect(up.contributions[0]!.delta).toBeCloseTo(0.2, 12);
    expect(up.contributions[1]!.delta).toBeCloseTo(0.3, 12);
  });

  it('plugin validation errors stop the calculation and are reported', () => {
    const failing: GamePlugin = { ...toyPlugin, validate: () => [{ level: 'error', code: 'x', message: 'bad input' }] };
    const r = evaluate(failing, toyData(), baseInput());
    expect(r.ok).toBe(false);
    expect(r.steps).toEqual([]);
    expect(r.issues[0]!.code).toBe('x');
  });

  it('an unknown skill is an error, not a silent zero', () => {
    const input = baseInput();
    input.rotation.steps[0]!.action.skillId = 'nope';
    const r = evaluate(toyPlugin, toyData(), input);
    expect(r.ok).toBe(false);
    expect(r.issues.some((i) => i.code === 'engine.skill-not-found')).toBe(true);
  });

  it('a non-finite zone value is an error (missing sparse level never becomes 0)', () => {
    const input = baseInput();
    input.rotation.steps[0]!.action.skillLevel = 2; // not entered
    const r = evaluate(toyPlugin, toyData(), input);
    expect(r.ok).toBe(false);
    expect(r.issues.some((i) => i.code === 'engine.non-finite')).toBe(true);
  });

  it('zones are multiplied in `order`, not in array order', () => {
    const reversed: GamePlugin = { ...toyPlugin, zones: [...toyPlugin.zones].reverse() };
    const input = baseInput();
    input.customModifiers = [mod('toy.up', 0.5)];
    const a = evaluate(toyPlugin, toyData(), input).steps[0]!;
    const b = evaluate(reversed, toyData(), input).steps[0]!;
    expect(b.zones.map((z) => z.key)).toEqual(a.zones.map((z) => z.key));
    expect(b.single.expected).toBe(a.single.expected);
  });
});

describe('per-action zone chain (zonesFor)', () => {
  const flatChain: GamePlugin = {
    ...toyPlugin,
    zonesFor: (action) =>
      action.tags.includes('mechanism:flat') ? toyPlugin.zones.filter((z) => z.key !== 'up') : undefined,
  };
  const fullKeys = ['power', 'rate', 'up', 'final', 'armor'];

  it('falls back to `zones` when zonesFor returns undefined', () => {
    const r = evaluate(flatChain, toyData(), baseInput());
    expect(r.steps[0]!.zones.map((z) => z.key)).toEqual(fullKeys);
  });

  it('a dropped zone no longer contributes to damage', () => {
    const input = baseInput();
    input.customModifiers = [mod('toy.up', 0.5)];
    input.rotation.steps[0]!.action.extraTags = ['mechanism:flat'];
    const r = evaluate(flatChain, toyData(), input);
    expect(r.steps[0]!.zones.map((z) => z.key)).toEqual(['power', 'rate', 'final', 'armor']);
    const full = evaluate(toyPlugin, toyData(), input);
    expect(r.steps[0]!.single.expected).toBeCloseTo(full.steps[0]!.single.expected / 1.5, 12);
  });

  it('each step gets its own chain', () => {
    const input = baseInput();
    const step = input.rotation.steps[0]!;
    input.rotation.steps = [
      { ...step, action: { ...step.action, extraTags: ['mechanism:flat'] } },
      { ...step },
    ];
    const r = evaluate(flatChain, toyData(), input);
    expect(r.steps[0]!.zones.some((z) => z.key === 'up')).toBe(false);
    expect(r.steps[1]!.zones.some((z) => z.key === 'up')).toBe(true);
  });

  it('the returned chain is still sorted by `order`', () => {
    const shuffled: GamePlugin = { ...toyPlugin, zonesFor: () => [...toyPlugin.zones].reverse() };
    const r = evaluate(shuffled, toyData(), baseInput());
    expect(r.steps[0]!.zones.map((z) => z.key)).toEqual(fullKeys);
  });
});

describe('non-finite result after multiply or accumulate', () => {
  const nonFiniteIssue = (r: ReturnType<typeof evaluate>) => r.issues.find((i) => i.code === 'engine.non-finite');

  it('zone product overflow keeps Infinity, sets ok false, and reports engine.non-finite', () => {
    const input = baseInput();
    input.customModifiers = [mod('toy.up', 1e308)];
    const r = evaluate(toyPlugin, toyData(), input);
    const up = r.steps[0]!.zones.find((z) => z.key === 'up')!;
    expect(Number.isFinite(up.value)).toBe(true);
    expect(r.totalExpected).toBe(Infinity);
    expect(r.steps[0]!.single.expected).toBe(Infinity);
    expect(r.ok).toBe(false);
    expect(nonFiniteIssue(r)?.level).toBe('error');
    expect(r.steps).toHaveLength(1);
  });

  it('a still-finite large zone product stays ok', () => {
    const input = baseInput();
    input.customModifiers = [mod('toy.up', 1e5)];
    const r = evaluate(toyPlugin, toyData(), input);
    expect(r.ok).toBe(true);
    expect(Number.isFinite(r.totalExpected)).toBe(true);
    expect(r.issues.some((i) => i.code === 'engine.non-finite')).toBe(false);
  });

  it('count overflow keeps Infinity and does not report success', () => {
    const input = baseInput();
    input.rotation.steps[0]!.count = 1e308;
    const r = evaluate(toyPlugin, toyData(), input);
    expect(Number.isFinite(r.steps[0]!.single.expected)).toBe(true);
    expect(r.steps[0]!.expected).toBe(Infinity);
    expect(r.totalExpected).toBe(Infinity);
    expect(r.ok).toBe(false);
    expect(r.issues.some((i) => i.code === 'engine.non-finite')).toBe(true);
  });

  it('each step can stay finite while the accumulated total overflows', () => {
    const input = baseInput();
    const step = input.rotation.steps[0]!;
    input.customModifiers = [mod('toy.up', 9e305)];
    input.rotation.steps = [{ ...step }, { ...step }];
    const r = evaluate(toyPlugin, toyData(), input);
    expect(Number.isFinite(r.steps[0]!.expected)).toBe(true);
    expect(Number.isFinite(r.steps[1]!.expected)).toBe(true);
    expect(r.totalExpected).toBe(Infinity);
    expect(r.ok).toBe(false);
    expect(r.issues.some((i) => i.code === 'engine.non-finite')).toBe(true);
    expect(r.steps).toHaveLength(2);
  });
});
