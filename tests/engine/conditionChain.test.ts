// FG-01: condition/panel iteration warnings. A chain of conditions deeper than the pass cap
// and a loop that never settles are reported under different codes, both with a chain id.
// The numbers must stay those of the pass cap (this file also pins them).
import { describe, expect, it } from 'vitest';
import { evaluate } from '../../src/engine';
import type { CalcResult, GamePlugin } from '../../src/engine';
import { diagnoseConditionChain } from '../../src/engine/conditionChain';
import {
  COND_CHAIN_TOO_DEEP_CODE,
  COND_CYCLE_CODE,
  TODO_COPY_COND_CHAIN_EXACT,
  TODO_COPY_COND_CHAIN_TRUNCATED,
} from '../../src/engine/conditionChainCopy';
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
function chain(n: number): Modifier[] {
  const mods: Modifier[] = [];
  for (let i = 0; i < n; i++) {
    const m = mod('toy.up', 0.5);
    m.id = `c${i}`;
    m.condition =
      i === 0
        ? { kind: 'statAtLeast', stat: 'power', value: 1 }
        : { kind: 'stacksAtLeast', modifierId: `c${i - 1}`, count: 1 };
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
  it.each([0, 1, 2])('depth %i settles within the pass cap and does not warn', (n) => {
    const r = run(flat, chain(n));
    expect(r.steps[0]!.warnings).toEqual([]);
    expect(up(r)).toBeCloseTo(1, 12);
  });

  it('depth 3 warns "chain too deep" with the chain id; the numbers are the settled ones', () => {
    const r = run(flat, chain(3));
    // The third pass already is the settled state: every link has dropped out.
    expect(up(r)).toBeCloseTo(1, 12);
    const [w] = r.steps[0]!.warnings;
    expect(codes(r)).toEqual([COND_CHAIN_TOO_DEEP_CODE]);
    expect(w).toContain('cond-chain:c0>c1>c2');
    expect(w).toContain('深度 3');
    expect(w).toContain(TODO_COPY_COND_CHAIN_EXACT);
    expect(r.warnings).toContain(w);
  });

  it('depth 4 warns, reports the real depth, and keeps the third-pass number', () => {
    const r = run(flat, chain(4));
    // Truncated by design (third pass, as before this change): c3 is still counted.
    expect(up(r)).toBeCloseTo(1.5, 12);
    const [w] = r.steps[0]!.warnings;
    expect(codes(r)).toEqual([COND_CHAIN_TOO_DEEP_CODE]);
    expect(w).toContain('cond-chain:c0>c1>c2>c3');
    expect(w).toContain('深度 4');
    expect(w).toContain(TODO_COPY_COND_CHAIN_TRUNCATED);
  });

  it('a loop that never settles warns "cycle" with the chain id, not "chain too deep"', () => {
    // power is 0 while the booster is active and 100 otherwise; the booster needs power >= 50.
    const booster = mod('toy.up', 0.5);
    booster.id = 'fx.boost';
    booster.condition = { kind: 'statAtLeast', stat: 'power', value: 50 };
    const loop: GamePlugin = {
      ...toyPlugin,
      panelSnapshot: (_i, _d, active) => ({ power: active.some((m) => m.id === 'fx.boost') ? 0 : 100 }),
    };
    const r = run(loop, [booster]);
    // Three passes from "active": off, on, off.
    expect(up(r)).toBeCloseTo(1, 12);
    const [w] = r.steps[0]!.warnings;
    expect(codes(r)).toEqual([COND_CYCLE_CODE]);
    expect(w).toContain('cond-chain:fx.boost');
    expect(w).toContain('周期 2');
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

  it('reports every step separately but only one entry per distinct warning in the total', () => {
    const input = toyInput();
    input.customModifiers = chain(3);
    input.rotation.steps.push({ ...input.rotation.steps[0]!, count: 2 });
    const r = evaluate(flat, toyData(), input);
    expect(r.steps.map((s) => s.warnings.length)).toEqual([1, 1]);
    expect(r.warnings.filter((w) => w.startsWith(COND_CHAIN_TOO_DEEP_CODE))).toHaveLength(1);
  });
});

describe('diagnoseConditionChain', () => {
  const ids = ['a', 'b', 'c'];
  it('marks a stable state past the cap as chain-too-deep and truncated', () => {
    const states = [[0, 1, 2], [1, 2], [2], []];
    const next = (s: readonly number[]) => s.slice(1);
    const d = diagnoseConditionChain(states, next, ids, 3);
    expect(d).toMatchObject({ kind: 'chain-too-deep', depth: 3, truncated: false, exceededLimit: false });
  });

  it('stops at its own limit for a chain that keeps changing without repeating', () => {
    let n = 0;
    const d = diagnoseConditionChain([[0], [1], [2], [3]], () => [4 + n++], ['a', 'b', 'c', 'd'], 3);
    expect(d.kind).toBe('chain-too-deep');
    expect(d.exceededLimit).toBe(true);
    expect(d.truncated).toBe(true);
  });

  it('detects a loop that returns to an earlier, non-adjacent state', () => {
    const d = diagnoseConditionChain([[0], [1], [0], [1]], (s) => (s[0] === 0 ? [1] : [0]), ids, 3);
    expect(d).toMatchObject({ kind: 'cycle', period: 2 });
  });
});
