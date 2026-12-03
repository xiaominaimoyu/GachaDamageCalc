// FG-01: condition/panel iteration warnings. A chain of conditions deeper than the pass cap
// and a loop that never settles are reported under different codes, both with a chain id.
// The numbers must stay those of the pass cap (this file also pins them).
import { describe, expect, it } from 'vitest';
import { evaluate } from '../../src/engine';
import type { CalcResult, GamePlugin } from '../../src/engine';
import { DIAGNOSIS_EXTRA_PASSES, diagnoseConditionChain } from '../../src/engine/conditionChain';
import { ALERT_CODES } from '../../src/engine/conditionChainCopy';
import { mod } from '../helpers/builders';
import { toyData, toyPlugin } from '../toy/toyPlugin';
import type { CalcInput, Modifier } from '../../src/schema/types';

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

const up = (r: CalcResult) => r.steps[0]!.zones.find((z) => z.key === 'up')!.value;
const codes = (r: CalcResult) => r.steps[0]!.warnings.map((w) => w.split(':')[0]);

// Panel power is a constant 0, so the head of every chain fails its panel condition.
const flat: GamePlugin = { ...toyPlugin, panelSnapshot: () => ({ power: 0 }) };

/**
 * A chain of `n` modifiers `c0..c(n-1)`: c0 needs power >= 1 (never true), and each
 * c(i) needs one stack of c(i-1). All start active, so c(i) drops out in pass i:
 * the active set changes in `n` passes before it settles.
 */
function chain(n: number, prefix = 'c'): Modifier[] {
  const mods: Modifier[] = [];
  for (let i = 0; i < n; i++) {
    const m = mod('toy.up', 0.5);
    m.id = `${prefix}${i}`;
    m.condition =
      i === 0
        ? { kind: 'statAtLeast', stat: 'power', value: 1 }
        : { kind: 'stacksAtLeast', modifierId: `${prefix}${i - 1}`, count: 1 };
    mods.push(m);
  }
  return mods;
}

function run(plugin: GamePlugin, mods: Modifier[]): CalcResult {
  const input = toyInput();
  input.customModifiers = mods;
  return evaluate(plugin, toyData(), input);
}

describe('condition chain depth warning', () => {
  // Depth counts dependency edges: c0 -> c1 -> c2 is depth 2 (silent), a fourth link makes 3.
  it.each([0, 1, 2, 3])('a chain of %i modifiers (depth <= 2) does not warn', (n) => {
    const r = run(flat, chain(n));
    expect(up(r)).toBeCloseTo(1, 12);
    expect(r.steps[0]!.warnings).toEqual([]);
    expect(r.warnings).toEqual([]);
  });

  it('depth 3 (four modifiers) warns with the chain ids; the number is still the third pass', () => {
    const r = run(flat, chain(4));
    // Third pass, as before this change: c3 has not dropped out yet.
    expect(up(r)).toBeCloseTo(1.5, 12);
    expect(r.steps[0]!.warnings).toEqual([
      `${ALERT_CODES.conditionDepth}: 第 1 步的条件依赖链过深（深度 3，最多迭代 3 遍）。已按最后一遍面板计算，链后段可能尚未稳定。涉及的修饰器：c0 → c1 → c2 → c3。请缩短这条依赖，或核对这些修饰器是否都该生效。`,
    ]);
    expect(r.warnings).toEqual(r.steps[0]!.warnings);
  });

  it('a deeper chain reports its real depth and the whole chain', () => {
    const r = run(flat, chain(6));
    expect(up(r)).toBeCloseTo(1 + 3 * 0.5, 12);
    const [w] = r.steps[0]!.warnings;
    expect(codes(r)).toEqual([ALERT_CODES.conditionDepth]);
    expect(w).toContain('深度 5');
    expect(w).toContain('涉及的修饰器：c0 → c1 → c2 → c3 → c4 → c5。');
  });

  const boosterLoop = (): { booster: Modifier; plugin: GamePlugin } => {
    // power is 0 while the booster is active and 100 otherwise; the booster needs power >= 50.
    const booster = mod('toy.up', 0.5);
    booster.id = 'fx.boost';
    booster.condition = { kind: 'statAtLeast', stat: 'power', value: 50 };
    const plugin: GamePlugin = {
      ...toyPlugin,
      panelSnapshot: (_i, _d, active) => ({
        power: active.some((m) => m.id === 'fx.boost') ? 0 : 100,
        gate: 0,
      }),
    };
    return { booster, plugin };
  };

  it('a loop that never settles warns "cycle" with the loop ids, not "depth"', () => {
    const { booster, plugin } = boosterLoop();
    const r = run(plugin, [booster]);
    // Three passes from "active": off, on, off.
    expect(up(r)).toBeCloseTo(1, 12);
    expect(r.steps[0]!.warnings).toEqual([
      `${ALERT_CODES.conditionCycle}: 第 1 步的条件互相引用，迭代 3 遍仍未稳定。已按最后一遍面板计算，相关修饰器的生效状态可能停在某一次切换。循环：fx.boost → fx.boost。请拆开互为条件的引用。`,
    ]);
  });

  it('a loop and a long chain in the same unstable set: only the cycle warning is sent', () => {
    const { booster, plugin } = boosterLoop();
    const heads = chain(6);
    // chain() gates c0 on `power`, which the loop flips; use the constant `gate` instead.
    heads[0]!.condition = { kind: 'statAtLeast', stat: 'gate', value: 1 };
    const r = run(plugin, [booster, ...heads]);
    expect(codes(r)).toEqual([ALERT_CODES.conditionCycle]);
    expect(r.steps[0]!.warnings[0]).toContain('循环：fx.boost');
  });

  it('is deterministic and does not touch the inputs', () => {
    const mods = chain(5);
    const before = JSON.stringify(mods);
    const a = run(flat, mods);
    const b = run(flat, mods);
    expect(JSON.stringify(mods)).toBe(before);
    expect(a.steps[0]!.warnings).toEqual(b.steps[0]!.warnings);
    expect(up(a)).toBe(up(b));
  });

  it('numbers the steps from 1 and keeps one entry per distinct step in the total', () => {
    const input = toyInput();
    input.customModifiers = chain(4);
    input.rotation.steps.push({ ...input.rotation.steps[0]!, count: 2 });
    const r = evaluate(flat, toyData(), input);
    expect(r.steps[0]!.warnings[0]).toContain('第 1 步');
    expect(r.steps[1]!.warnings[0]).toContain('第 2 步');
    expect(r.warnings).toHaveLength(2);
  });

  it('never emits the retired code engine.condition', () => {
    for (const n of [3, 4, 6]) expect(run(flat, chain(n)).warnings.join('\n')).not.toMatch(/engine\.condition(?!-)/);
  });
});

describe('diagnoseConditionChain', () => {
  const ids = ['a', 'b', 'c', 'd'];
  it('counts edges: a stable state after three changing passes is depth 2', () => {
    const states = [[0, 1, 2], [1, 2], [2], []];
    const d = diagnoseConditionChain(states, (s) => s.slice(1), ids);
    expect(d).toMatchObject({ kind: 'chain', depth: 2, exceededLimit: false, chainIds: ['a', 'b', 'c'] });
  });

  it('a stable state after four changing passes is depth 3', () => {
    const states = [[0, 1, 2, 3], [1, 2, 3], [2, 3], [3]];
    const d = diagnoseConditionChain(states, (s) => s.slice(1), ids);
    expect(d).toMatchObject({ kind: 'chain', depth: 3, chainIds: ['a', 'b', 'c', 'd'] });
  });

  it('stops at its own limit for a chain that keeps changing without repeating', () => {
    let n = 0;
    const ids = Array.from({ length: 80 }, (_, i) => `m${i}`);
    const d = diagnoseConditionChain([[0], [1], [2], [3]], () => [4 + n++], ids);
    expect(d).toMatchObject({ kind: 'chain', exceededLimit: true, depth: 34 });
    // seed + 3 recorded states, plus exactly DIAGNOSIS_EXTRA_PASSES more; depth = len - 2.
    expect(d.depth).toBe(1 + 3 + DIAGNOSIS_EXTRA_PASSES - 2);
  });

  it('detects a loop that returns to an earlier, non-adjacent state', () => {
    const d = diagnoseConditionChain([[0], [1], [0], [1]], (s) => (s[0] === 0 ? [1] : [0]), ids);
    expect(d.kind).toBe('cycle');
    expect(d.cycleIds).toEqual(['a', 'b', 'a']);
  });
});

describe('diagnosis budget and isolation', () => {
  it('pins the extra-pass budget at 32: 35 modifiers are exact, 36 are a lower bound', () => {
    expect(DIAGNOSIS_EXTRA_PASSES).toBe(32);
    const exact = run(flat, chain(35));
    // Third pass drops the first three links; 32 remain.
    expect(up(exact)).toBeCloseTo(1 + 32 * 0.5, 12);
    expect(codes(exact)).toEqual([ALERT_CODES.conditionDepth]);
    expect(exact.steps[0]!.warnings[0]).toContain('深度 34');
    expect(exact.steps[0]!.warnings[0]).not.toContain('至少');
    const capped = run(flat, chain(36));
    // Same three-pass truncation leaves 33 links, one more than the exact case.
    expect(up(capped)).toBeCloseTo(1 + 33 * 0.5, 12);
    expect(capped.steps[0]!.warnings[0]).toContain('至少 34 层');
    expect(capped.steps[0]!.warnings[0]).not.toContain('深度 34');
  });

  it('a two-modifier oscillation warns cycle and lists both ids, wrapping to the start', () => {
    // A is on iff B is off, B is on iff A is off. Seed both on: both off, both on, both off.
    const a = mod('toy.up', 0.5);
    a.id = 'fx.a';
    a.condition = { kind: 'statAtLeast', stat: 'bOff', value: 1 };
    const b = mod('toy.up', 0.5);
    b.id = 'fx.b';
    b.condition = { kind: 'statAtLeast', stat: 'aOff', value: 1 };
    const plugin: GamePlugin = {
      ...toyPlugin,
      panelSnapshot: (_i, _d, active) => ({
        bOff: active.some((m) => m.id === 'fx.b') ? 0 : 1,
        aOff: active.some((m) => m.id === 'fx.a') ? 0 : 1,
      }),
    };
    const r = run(plugin, [a, b]);
    expect(up(r)).toBeCloseTo(1, 12);
    expect(codes(r)).toEqual([ALERT_CODES.conditionCycle]);
    expect(r.steps[0]!.warnings[0]).toContain('循环：fx.a → fx.b → fx.a');
  });

  it('two roots that flip together report the longer chain\'s edge count, with no off-by-one', () => {
    const r = run(flat, [...chain(3, 'a'), ...chain(5, 'b')]);
    expect(codes(r)).toEqual([ALERT_CODES.conditionDepth]);
    expect(r.steps[0]!.warnings[0]).toContain('深度 4');
    expect(r.steps[0]!.warnings[0]).not.toContain('至少');
    const even = run(flat, [...chain(4, 'a'), ...chain(4, 'b')]);
    expect(even.steps[0]!.warnings[0]).toContain('深度 3');
    const silent = run(flat, [...chain(3, 'a'), ...chain(3, 'b')]);
    expect(silent.steps[0]!.warnings).toEqual([]);
  });

  it('diagnosis does not change the third-pass numbers (chained vs frozen active set)', () => {
    // After three passes a chain of n keeps the last n-3 links, same as those links with no conditions.
    const freeze = (ids: string[]) =>
      ids.map((id) => {
        const m = mod('toy.up', 0.5);
        m.id = id;
        return m;
      });
    const cases: { live: Modifier[]; frozen: Modifier[]; plugin: GamePlugin }[] = [
      { live: chain(4), frozen: freeze(['c3']), plugin: flat },
      { live: chain(6), frozen: freeze(['c3', 'c4', 'c5']), plugin: flat },
      { live: chain(36), frozen: freeze(Array.from({ length: 33 }, (_, i) => `c${i + 3}`)), plugin: flat },
    ];
    const booster = mod('toy.up', 0.5);
    booster.id = 'fx.boost';
    booster.condition = { kind: 'statAtLeast', stat: 'power', value: 50 };
    const loop: GamePlugin = {
      ...toyPlugin,
      panelSnapshot: (_i, _d, active) => ({ power: active.some((m) => m.id === 'fx.boost') ? 0 : 100 }),
    };
    cases.push({ live: [booster], frozen: [], plugin: loop });

    for (const c of cases) {
      const diagnosed = run(c.plugin, c.live);
      const baseline = run(c.plugin, c.frozen);
      expect(diagnosed.ok).toBe(baseline.ok);
      expect(up(diagnosed)).toBe(up(baseline));
      expect(diagnosed.totalNoCrit).toBe(baseline.totalNoCrit);
      expect(diagnosed.totalCrit).toBe(baseline.totalCrit);
      expect(diagnosed.totalExpected).toBe(baseline.totalExpected);
    }
  });
});
