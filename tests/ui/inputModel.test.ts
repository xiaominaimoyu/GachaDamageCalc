// Pure derivation behind the new input controls. Fixture numbers only.
import { describe, expect, it } from 'vitest';
import { wuwaInputs } from '../../src/games/wuwa/inputCopy';
import { INPUT_CONFIG } from '../../src/ui/inputConfig';
import type { InputConfig } from '../../src/ui/inputConfig';
import { wuwaPlugin } from '../../src/games/wuwa/plugin';
import {
  collectGates,
  convertReports,
  convertStatus,
  fill,
  gateLines,
  harmonyState,
  parseTyped,
  rewriteInactiveReason,
  stepList,
  tierModel,
  tierState,
} from '../../src/ui/inputModel';
import { withEnemyTier, unsetPolicy } from '../../src/ui/state';
import type { Modifier } from '../../src/schema/types';
import { gameData, hero, input, member, mod, skill } from '../helpers/builders';
import { calc } from '../helpers/calc';

const harmony = wuwaInputs.harmony!;
const gate = wuwaInputs.stackGate!;
const tierTable = { points: [{ tier: 2, value: 120 }, { tier: 5, value: 480 }] };

function tierData() {
  const tiered = skill({ id: 'fx.t.s1', mechanism: 'resonance' });
  tiered.tierBase = tierTable;
  return gameData([hero({ id: 'fx.t', skills: [tiered, skill({ id: 'fx.t.s2' })] })]);
}
function tierInput(skillIds: string[]) {
  return input({
    main: member({ characterId: 'fx.t' }),
    rotation: {
      name: 'r',
      steps: skillIds.map((id, n) => ({ action: { id: `a${n}`, skillId: id, hitLabel: 'h1', skillLevel: 10 }, count: 1, toggles: [] })),
    },
  });
}

describe('fill and stepList', () => {
  it('fills known names and leaves unknown ones alone', () => {
    expect(fill('第 {a} 步，{b}', { a: 2, b: 'x' })).toBe('第 2 步，x');
    expect(fill('{missing}', {})).toBe('{missing}');
    expect(stepList([0, 2])).toBe('1、3');
  });
});

describe('tier model and state', () => {
  it.each(['__proto__', 'constructor', 'toString', 'hasOwnProperty'] as const)(
    'returns undefined and does not throw when the main character id is %s',
    (id) => {
      const start = input({ main: member({ characterId: id }) });
      expect(() => tierModel(gameData(), start)).not.toThrow();
      expect(tierModel(gameData(), start)).toBeUndefined();
    },
  );

  it('is absent when no step uses a tier table', () => {
    expect(tierModel(tierData(), tierInput(['fx.t.s2']))).toBeUndefined();
  });

  it('takes the union of tables over every step, not only the focused one', () => {
    const model = tierModel(tierData(), tierInput(['fx.t.s2', 'fx.t.s1']))!;
    expect(model.steps.map((s) => s.index)).toEqual([1]);
    expect(model.options).toEqual([2, 5]);
  });

  it('separates empty, ok and an out-of-table tier without remapping it', () => {
    const model = tierModel(tierData(), tierInput(['fx.t.s1']))!;
    expect(tierState(model, undefined).status).toBe('empty');
    expect(tierState(model, 5)).toEqual({ status: 'ok', failing: [] });
    const bad = tierState(model, 3);
    expect(bad.status).toBe('error');
    expect(bad.failing).toEqual([0]);
    expect(bad.extraOption).toBe(3);
  });

  it('removes the key when the tier is cleared and never stores undefined', () => {
    const set = withEnemyTier(input(), 5);
    expect(set.enemy.tier).toBe(5);
    const cleared = withEnemyTier(set, undefined);
    expect(Object.hasOwn(cleared.enemy, 'tier')).toBe(false);
    expect(withEnemyTier(input(), undefined)).toEqual(input());
  });
});

describe('harmony state', () => {
  const policies = (p: Record<string, number | string>) => p;

  it('is empty, partial or ok exactly as the engine decides', () => {
    expect(harmonyState(harmony, undefined).kind).toBe('empty');
    expect(harmonyState(harmony, policies({ harmonyAmp: 80 }))).toMatchObject({ kind: 'partial', missing: 'responders' });
    expect(harmonyState(harmony, policies({ harmonyResponders: 2 }))).toMatchObject({ kind: 'partial', missing: 'amp' });
    const ok = harmonyState(harmony, policies({ harmonyAmp: 100, harmonyResponders: 2 }));
    expect(ok.kind).toBe('ok');
    expect(ok.preview?.bonus).toBeCloseTo(0.36, 12);
    expect(ok.preview).toMatchObject({ ampUsed: 100, layers: 3 });
  });

  it('treats a stored non-number as absent, like the engine', () => {
    expect(harmonyState(harmony, policies({ harmonyAmp: '100', harmonyResponders: 2 })).kind).toBe('partial');
    expect(harmonyState(harmony, policies({ harmonyAmp: Number.NaN, harmonyResponders: 2 })).kind).toBe('partial');
  });

  it('keeps zero as a value: both zero is "ok", not "empty"', () => {
    const st = harmonyState(harmony, policies({ harmonyAmp: 0, harmonyResponders: 0 }));
    expect(st.kind).toBe('ok');
    expect(st.preview?.bonus).toBe(0);
  });

  it('warns on a negative amp and a fractional responder count, and keeps the values', () => {
    const st = harmonyState(harmony, policies({ harmonyAmp: -20, harmonyResponders: 1.5 }));
    expect(st.amp).toBe(-20);
    expect(st.ampWarn).toBe(harmony.copy.warnNegativeAmp);
    expect(st.respondersWarn).toContain('1');
    expect(st.preview).toMatchObject({ ampUsed: 0, layers: 2 });
  });

  it('has the unusual-range warning off by default and on only when thresholds are given', () => {
    const big = policies({ harmonyAmp: 9999, harmonyResponders: 99 });
    expect(INPUT_CONFIG.unusualWarning.enabled).toBe(false);
    expect(harmonyState(harmony, big).ampWarn).toBeUndefined();
    expect(harmonyState(harmony, big).respondersWarn).toBeUndefined();
    const on: InputConfig = { ...INPUT_CONFIG, unusualWarning: { enabled: true, ampAbove: 500, respondersAbove: 10 } };
    expect(harmonyState(harmony, big, on).ampWarn).toBe(harmony.copy.warnAmpUnusual);
    expect(harmonyState(harmony, big, on).respondersWarn).toBe(harmony.copy.warnRespondersUnusual);
    const enabledNoThreshold: InputConfig = { ...INPUT_CONFIG, unusualWarning: { enabled: true } };
    expect(harmonyState(harmony, big, enabledNoThreshold).ampWarn).toBeUndefined();
  });

  it('removes a policy key instead of writing zero', () => {
    const i = input({ policies: { harmonyAmp: 5, other: 'x' } });
    const next = unsetPolicy(i, 'harmonyAmp');
    expect(Object.hasOwn(next.policies ?? {}, 'harmonyAmp')).toBe(false);
    expect(next.policies?.other).toBe('x');
    expect(unsetPolicy(input(), 'harmonyAmp')).toEqual(input());
  });

  it('parses typed text: empty, finite, or invalid', () => {
    expect(parseTyped('  ')).toEqual({ kind: 'empty' });
    expect(parseTyped('-12.5')).toEqual({ kind: 'number', value: -12.5 });
    expect(parseTyped('abc').kind).toBe('invalid');
    expect(parseTyped('1e999').kind).toBe('invalid');
    expect(parseTyped('NaN').kind).toBe('invalid');
    expect(parseTyped('0x10').kind).toBe('invalid');
    expect(parseTyped('0b11').kind).toBe('invalid');
    expect(parseTyped('0o17').kind).toBe('invalid');
    expect(parseTyped('1.5e2')).toEqual({ kind: 'number', value: 150 });
  });
});

describe('stack gates', () => {
  const dep = (id: string, source: string, count: number): Modifier => {
    const m = mod('zone.bonus', 0.1);
    m.id = id;
    m.label = `dep ${id}`;
    m.condition = { kind: 'stacksAtLeast', modifierId: source, count };
    return m;
  };

  it('collects each gate once, including gates inside an AND list', () => {
    const a = dep('a', 's', 3);
    const b = mod('zone.bonus', 0.1);
    b.id = 'b';
    b.label = 'dep b';
    b.condition = [{ kind: 'statAtLeast', stat: 'critRate', value: 0.1 }, { kind: 'stacksAtLeast', modifierId: 's', count: 5 }];
    const gates = collectGates([a, a, b]);
    expect(gates.map((g) => [g.depId, g.count])).toEqual([['a', 3], ['b', 5]]);
  });

  it('names the unmet dependency, summarises several, and says when a gate is met', () => {
    const gates = collectGates([dep('a', 's', 3), dep('b', 's', 5)]);
    expect(gateLines(gates.slice(0, 1), 2, gate)[0]).toMatchObject({ tone: 'warn', text: '需要至少 3 层，当前 2 层。「dep a」未生效。' });
    const many = gateLines(gates, 1, gate);
    expect(many).toHaveLength(1);
    expect(many[0]!.text).toBe('2 项增益未达到层数门槛。');
    expect(gateLines(gates.slice(0, 1), 3, gate)[0]).toMatchObject({ tone: 'ok', text: '已达到 3 层门槛，「dep a」生效中。' });
  });

  it('rewrites the engine reason with the source label and tells "off" from "too few"', () => {
    const source = mod('zone.bonus', 0.1, { stacks: { max: 5, default: 2 } });
    source.id = 'fx.src';
    source.label = '来源标签';
    const mods = new Map([[source.id, source]]);
    expect(rewriteInactiveReason('层数 fx.src 2 < 3', mods, new Set(['fx.src']), gate)).toBe(
      '层数未达标：来源标签 当前 2，需要至少 3',
    );
    expect(rewriteInactiveReason('层数 fx.src 0 < 3', mods, new Set(), gate)).toBe(
      '层数来源未生效：来源标签 当前按 0 层计，需要至少 3',
    );
    expect(rewriteInactiveReason('层数 fx.gone 0 < 1', mods, new Set(), gate)).toBe('层数未达标：fx.gone 当前 0，需要至少 1');
    expect(rewriteInactiveReason('面板 critRate 0.1000 < 0.7', mods, new Set(), gate)).toBe('面板 critRate 0.1000 < 0.7');
    expect(rewriteInactiveReason('层数 fx.src 2 < 3', mods, undefined, undefined)).toBe('层数 fx.src 2 < 3');
  });
});

describe('convertStatus', () => {
  const spec = { stat: 'x', per: 0.01, gain: 0.001, cap: 0.025 };

  it('counts steps with the engine aligner and marks the cap', () => {
    const st = convertStatus(spec, { x: 0.29 });
    expect(st.steps).toBe(29);
    expect(st.raw).toBeCloseTo(0.029, 12);
    expect(st.value).toBeCloseTo(0.025, 12);
    expect(st).toMatchObject({ capped: true, kind: 'capped', unknownSource: false });
  });

  it('is open below the cap, zero below one step, unknown without the key', () => {
    expect(convertStatus(spec, { x: 0.02 })).toMatchObject({ kind: 'open', steps: 2 });
    expect(convertStatus(spec, { x: 0.009 })).toMatchObject({ kind: 'zero', value: 0, steps: 0 });
    expect(convertStatus(spec, {})).toMatchObject({ kind: 'unknown', unknownSource: true, value: 0 });
  });

  it('reports a raw value equal to the cap as capped, and a negative gain as open', () => {
    const exact = convertStatus({ ...spec, cap: 0.002 }, { x: 0.02 });
    expect(exact).toMatchObject({ kind: 'capped', raw: exact.value });
    expect(convertStatus({ stat: 'x', per: 0.01, gain: -0.001, cap: 0.025 }, { x: 0.05 })).toMatchObject({ kind: 'open' });
  });
});

describe('convertReports', () => {
  function withMod(base: Modifier, extra: Partial<Modifier>): Modifier {
    return { ...base, ...extra };
  }

  it('marks a row inactive when a toggle keeps the convert off', () => {
    const conv = withMod(mod('stat.atkPct', 0), {
      id: 'fx.conv',
      label: '转化示例',
      op: 'convert',
      toggle: 'toggle.conv',
      convert: { stat: 'energyRegen', per: 0.01, gain: 0.001, cap: 0.025 },
    });
    const data = gameData([hero({ passives: [conv] })]);
    const start = input();
    const result = calc(start, data);
    const modifiers = new Map<string, Modifier>([[conv.id, conv]]);
    const reports = convertReports(wuwaPlugin, data, start, 0, result, modifiers);
    expect(reports).toHaveLength(1);
    expect(reports[0]).toMatchObject({ state: 'inactive', ambiguousPanel: false });
    expect(reports[0]!.status).toBeUndefined();
  });

  it('flags an ambiguous panel when two modifiers share an id', () => {
    const first = withMod(mod('stat.critRate', 0.3), { id: 'fx.dup', label: '重复编号甲' });
    const second = withMod(mod('stat.critRate', 0.2), { id: 'fx.dup', label: '重复编号乙' });
    const conv = withMod(mod('stat.atkPct', 0), {
      id: 'fx.conv',
      label: '转化示例',
      op: 'convert',
      convert: { stat: 'critRate', per: 0.1, gain: 0.01, cap: 0.05 },
    });
    const data = gameData([hero({ passives: [first, conv] })]);
    const start = input({ customModifiers: [second] });
    const result = calc(start, data);
    const modifiers = new Map<string, Modifier>();
    for (const m of [...wuwaPlugin.collectModifiers(start, data), ...start.customModifiers]) {
      if (!modifiers.has(m.id)) modifiers.set(m.id, m);
    }
    const reports = convertReports(wuwaPlugin, data, start, 0, result, modifiers);
    expect(reports[0]).toMatchObject({ state: 'active', ambiguousPanel: true });
    expect(reports[0]!.status?.kind).toBe('open');
  });
});
