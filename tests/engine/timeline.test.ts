import { describe, expect, it } from 'vitest';
import {
  compileTimeline,
  evaluate,
  evaluateBuild,
  evaluateTimeline,
  resolveActiveState,
} from '../../src/engine';
import type { GamePlugin, Issue } from '../../src/engine';
import type { CalcInput, GameData, Modifier, Provenance, TimelineSpec } from '../../src/schema';

const PROV: Provenance = {
  sources: [{ kind: 'ingame', accessedAt: '2026-12-27' }],
  gameVersion: '1.0',
  schemaVersion: 1,
  enteredAt: '2026-12-27',
  status: 'reviewed',
  confidence: 'primary',
};

function makeMod(
  id: string,
  value: number,
  extra: Partial<Modifier> = {},
): Modifier {
  return {
    id,
    label: id,
    target: 'bonus',
    op: 'add',
    value,
    appliesTo: 'always',
    provenance: PROV,
    ...extra,
  };
}

function makeSyntheticData(): GameData {
  return {
    characters: {
      'char.main': {
        id: 'char.main',
        name: 'Main',
        element: 'electro',
        weaponType: 'sword',
                baseStats: {
          hp: { points: [{ level: 90, value: 10000 }] },
          atk: { points: [{ level: 90, value: 1000 }] },
          def: { points: [{ level: 90, value: 1000 }] },
        },
        skills: [
          {
            id: 'skill.single',
            name: 'Single',
            nameType: 'skill',
            dmgType: 'skill',
            tags: ['skill'],
            scalesWith: 'atk',
            hits: [
              { label: 'h1', mv: { points: [{ level: 10, value: 1.0 }] } },
              { label: 'h2', mv: { points: [{ level: 10, value: 2.0 }] } },
            ],
            flatDamage: 0,
            provenance: PROV,
          },
        ],
        passives: [],
        chain: [],
        provenance: PROV,
      },
      'char.sub': {
        id: 'char.sub',
        name: 'Sub',
        element: 'electro',
        weaponType: 'sword',
                baseStats: {
          hp: { points: [{ level: 90, value: 10000 }] },
          atk: { points: [{ level: 90, value: 800 }] },
          def: { points: [{ level: 90, value: 800 }] },
        },
        skills: [],
        passives: [],
        chain: [],
        provenance: PROV,
      },
    },
    weapons: {
      'wpn.a': {
        id: 'wpn.a',
        name: 'Sword',
        type: 'sword',
                baseAtk: { points: [{ level: 90, value: 500 }] },
        subStat: { stat: 'atkPct', value: { points: [{ level: 90, value: 0 }] } },
        passive: [],
        provenance: PROV,
      },
    },
    echoSets: {},
    effects: {
      'eff.dot': {
        id: 'eff.dot',
        name: 'DoT',
        element: 'electro',
        mechanism: 'effect',
        fixedBase: { points: [{ level: 90, value: 1000 }] },
        stackBase: { points: [{ stacks: 1, value: 100 }, { stacks: 2, value: 250 }, { stacks: 3, value: 500 }] },
        provenance: PROV,
      },
    },
    manifest: { gameId: 'synth', dataVersion: '1.0', schemaVersion: 1, files: [] },
  };
}

function makeSyntheticPlugin(extraMods: Modifier[] = []): GamePlugin {
  const validate = (input: CalcInput, data: GameData, deferred?: ReadonlySet<number>): Issue[] => {
    const issues: Issue[] = [];
    for (let i = 0; i < input.rotation.steps.length; i++) {
      const step = input.rotation.steps[i]!;
      if (step.action.effectId !== undefined) {
        const eff = data.effects?.[step.action.effectId];
        if (!eff) {
          issues.push({ level: 'error', code: 'effect.unknown', message: `step ${i}: unknown effect` });
          continue;
        }
        if (!deferred?.has(i)) {
          const s = step.action.stacks;
          if (s === undefined || !eff.stackBase.points.some((p) => p.stacks === s)) {
            issues.push({ level: 'error', code: 'base.stacks-missing', message: `step ${i}: stacks missing` });
          }
        }
      }
    }
    return issues;
  };

  return {
    id: 'synth',
    displayName: 'Synth',
    schemaVersion: 1,
    tags: ['skill', 'element:electro'],
    tagLabels: { skill: '技能', 'element:electro': '导电' },
    zones: [
      {
        key: 'base',
        label: 'Base',
        order: 1,
        collect: [],
        combine: { kind: 'custom', fn: (ctx) => ctx.stats.base ?? 0 },
        sourceRefs: [],
      },
      {
        key: 'mv',
        label: 'MV',
        order: 2,
        collect: [],
        combine: { kind: 'custom', fn: (ctx) => ctx.stats.mv ?? 1 },
        sourceRefs: [],
      },
      {
        key: 'bonus',
        label: 'Bonus',
        order: 3,
        collect: ['bonus'],
        combine: { kind: 'onePlusSum' },
        sourceRefs: [],
      },
    ],
    loadData: async () => makeSyntheticData(),
    collectModifiers: () => extraMods,
    resolveBaseStat: (_input, data, _mods, step) => {
      if (step.action.effectId !== undefined) {
        const eff = data.effects?.[step.action.effectId];
        const pt = eff?.stackBase.points.find((p) => p.stacks === step.action.stacks);
        return pt?.value ?? Number.NaN;
      }
      return 1000;
    },
    resolveMotionValue: (_input, data, _mods, step) => {
      if (step.action.effectId !== undefined) return 1;
      const char = data.characters['char.main']!;
      const skill = char.skills.find((s) => s.id === step.action.skillId);
      if (!skill) return Number.NaN;
      const hits = step.action.hitLabel ? skill.hits.filter((h) => h.label === step.action.hitLabel) : skill.hits;
      return hits.reduce((sum, h) => sum + (h.mv.points.find((p) => p.level === step.action.skillLevel)?.value ?? 0), 0);
    },
    validate,
    validateTimelineBase: validate,
  };
}

function makeBaseInput(overrides: Partial<CalcInput> = {}): CalcInput {
  return {
    gameId: 'synth',
    dataVersion: '1.0',
    main: {
      characterId: 'char.main',
      level: 90,
      chain: 0,
      weaponId: 'wpn.a',
      weaponLevel: 90,
      refine: 1,
      echoes: [],
    },
    teammates: [
      {
        characterId: 'char.sub',
        level: 90,
        chain: 0,
        weaponId: 'wpn.a',
        weaponLevel: 90,
        refine: 1,
        echoes: [],
      },
    ],
    enemy: { level: 90, res: { electro: 0 } },
    rotation: {
      name: 'test-rot',
      steps: [
        {
          action: { id: 'act.1', skillId: 'skill.single', skillLevel: 10 },
          count: 6,
          toggles: [],
        },
      ],
    },
    customModifiers: [],
    ...overrides,
  };
}

function deepFreeze<T>(obj: T): T {
  if (obj !== null && typeof obj === 'object') {
    Object.freeze(obj);
    for (const v of Object.values(obj as Record<string, unknown>)) {
      deepFreeze(v);
    }
  }
  return obj;
}

describe('timeline simulation engine', () => {
  it('T10: half-open [1000, 2000) window hits at 999, 1000, 1999, 2000', () => {
    const data = makeSyntheticData();
    const buffMod = makeMod('m.win', 0.5);
    const plugin = makeSyntheticPlugin([buffMod]);
    const timeline: TimelineSpec = {
      version: 1,
      enabled: true,
      durationMs: 5000,
      actions: [999, 1000, 1999, 2000].map((t, idx) => ({
        id: `a${idx}`,
        type: 'damage',
        kind: 'skill',
        characterId: 'char.main',
        startMs: t,
        endMs: t,
        stepIndex: 0,
        stepActionId: 'act.1',
        occurrence: idx,
        hits: [{ id: 'h1', hitAtMs: t }],
      })),
      buffs: [
        {
          id: 'b.win',
          label: 'Win',
          source: { kind: 'character', characterId: 'char.main' },
          target: { kind: 'existing', modifierId: 'm.win' },
          trigger: { kind: 'window', startMs: 1000, endMs: 2000 },
          refresh: 'refresh',
          switchRule: { mode: 'keep' },
        },
      ],
    };

    const res = evaluateTimeline(plugin, data, makeBaseInput({ timeline }));
    expect(res.ok).toBe(true);
    // Base 1000 * MV 3.0 = 3000 without buff; 4500 with +50% buff
    expect(res.actions.map((a) => a.damage.expected)).toEqual([3000, 4500, 4500, 3000]);
  });

  it('T11: same-ms expiry runs before re-trigger under ignore policy', () => {
    const timeline: TimelineSpec = {
      version: 1,
      enabled: true,
      durationMs: 5000,
      actions: [],
      buffs: [
        {
          id: 'b.ign',
          label: 'Ignore',
          source: { kind: 'manual' },
          target: { kind: 'track' },
          trigger: { kind: 'at', timesMs: [1000, 2000], durationMs: 1000 },
          refresh: 'ignore',
          stacking: { maxStacks: 3, increment: 1 },
          decay: { kind: 'all' },
          switchRule: { mode: 'keep' },
        },
      ],
    };
    const stAt2000 = resolveActiveState(timeline, 2000, undefined, 'char.main');
    expect(stAt2000.active).toHaveLength(1);
    expect(stAt2000.active[0]!.stacks).toBe(1);
    expect(stAt2000.active[0]!.nextExpiryMs).toBe(3000);
  });

  it('T12 & T14: refresh, independent, ignore and stack capping warning', () => {
    const mkTl = (refresh: 'refresh' | 'independent' | 'ignore'): TimelineSpec => ({
      version: 1,
      enabled: true,
      durationMs: 10_000,
      actions: [],
      buffs: [
        {
          id: 'b.stk',
          label: 'Stack',
          source: { kind: 'manual' },
          target: { kind: 'track' },
          trigger: { kind: 'at', timesMs: [0, 500, 1000], durationMs: 1000 },
          refresh,
          stacking: { maxStacks: 2, increment: 1 },
          decay: { kind: 'all' },
          switchRule: { mode: 'keep' },
        },
      ],
    });

    // refresh: 0->1 (exp 1000), 500->2 (exp 1500), 1000->capped at 2 (exp 2000) + warning
    const cRef = compileTimeline(mkTl('refresh'), undefined, 'char.main');
    expect(cRef.issues.some((i) => i.code === 'timeline.stack-capped')).toBe(true);
    expect(resolveActiveState(mkTl('refresh'), 1500, undefined, 'char.main').active[0]?.stacks).toBe(2);

    // independent: 0->1 (exp 1000), 500->2 (exp 1500), at 1000 first expires -> 1, then +1 -> 2 (exp 2000)
    expect(resolveActiveState(mkTl('independent'), 1200, undefined, 'char.main').active[0]?.stacks).toBe(2);
    expect(resolveActiveState(mkTl('independent'), 1600, undefined, 'char.main').active[0]?.stacks).toBe(1);

    // ignore: 0->1 (exp 1000), 500 ignored (still 1, exp 1000), 1000 expires then +1 (exp 2000)
    expect(resolveActiveState(mkTl('ignore'), 600, undefined, 'char.main').active[0]?.stacks).toBe(1);
    expect(resolveActiveState(mkTl('ignore'), 1000, undefined, 'char.main').active[0]?.nextExpiryMs).toBe(2000);
  });

  it('T13: decay modes (all, perStack, interval) and disallowed combinations', () => {
    // interval decay: start at 0 with 3 stacks, duration 5000, interval 1000 amount 1
    const tlInterval: TimelineSpec = {
      version: 1,
      enabled: true,
      durationMs: 6000,
      actions: [],
      buffs: [
        {
          id: 'b.int',
          label: 'Interval',
          source: { kind: 'manual' },
          target: { kind: 'track' },
          trigger: { kind: 'at', timesMs: [0], durationMs: 5000 },
          refresh: 'refresh',
          stacking: { maxStacks: 3, increment: 3 },
          decay: { kind: 'interval', intervalMs: 1000, amount: 1 },
          switchRule: { mode: 'keep' },
        },
      ],
    };
    expect(resolveActiveState(tlInterval, 500, undefined, 'char.main').active[0]?.stacks).toBe(3);
    expect(resolveActiveState(tlInterval, 1000, undefined, 'char.main').active[0]?.stacks).toBe(2);
    expect(resolveActiveState(tlInterval, 2000, undefined, 'char.main').active[0]?.stacks).toBe(1);
    expect(resolveActiveState(tlInterval, 3000, undefined, 'char.main').active).toHaveLength(0);

    // Disallowed: perStack + refresh -> timeline.stack-config
    const badCombo = compileTimeline(
      {
        ...tlInterval,
        buffs: [{ ...tlInterval.buffs[0]!, refresh: 'refresh', decay: { kind: 'perStack' } }],
      },
      undefined,
      'char.main',
    );
    expect(badCombo.issues.some((i) => i.code === 'timeline.stack-config')).toBe(true);

    // Disallowed: interval + independent -> timeline.stack-config
    const badCombo2 = compileTimeline(
      {
        ...tlInterval,
        buffs: [{ ...tlInterval.buffs[0]!, refresh: 'independent' }],
      },
      undefined,
      'char.main',
    );
    expect(badCombo2.issues.some((i) => i.code === 'timeline.stack-config')).toBe(true);
  });

  it('T15: switch rules (keep, removeOnLeave, removeOnAnySwitch, no-op self-switch)', () => {
    const tl: TimelineSpec = {
      version: 1,
      enabled: true,
      durationMs: 5000,
      initialActiveId: 'char.main',
      actions: [
        // Self-switch at 500: must be no-op!
        { id: 'sw.noop', type: 'switch', characterId: 'char.main', startMs: 500, endMs: 500 },
        // Real switch to char.sub at 1000
        { id: 'sw.1', type: 'switch', characterId: 'char.sub', startMs: 1000, endMs: 1000 },
      ],
      buffs: [
        {
          id: 'b.keep',
          label: 'Keep',
          source: { kind: 'manual' },
          target: { kind: 'track' },
          trigger: { kind: 'window', startMs: 0, endMs: 4000 },
          refresh: 'refresh',
          stacking: { maxStacks: 1, increment: 1 },
          decay: { kind: 'all' },
          switchRule: { mode: 'keep' },
        },
        {
          id: 'b.leave',
          label: 'LeaveMain',
          source: { kind: 'manual' },
          target: { kind: 'track' },
          trigger: { kind: 'window', startMs: 0, endMs: 4000 },
          refresh: 'refresh',
          stacking: { maxStacks: 1, increment: 1 },
          decay: { kind: 'all' },
          switchRule: { mode: 'removeOnLeave', characterId: 'char.main' },
        },
        {
          id: 'b.any',
          label: 'AnySwitch',
          source: { kind: 'manual' },
          target: { kind: 'track' },
          trigger: { kind: 'window', startMs: 0, endMs: 4000 },
          refresh: 'refresh',
          stacking: { maxStacks: 1, increment: 1 },
          decay: { kind: 'all' },
          switchRule: { mode: 'removeOnAnySwitch' },
        },
      ],
    };

    // At 500 (self-switch), all 3 remain active
    expect(resolveActiveState(tl, 500, undefined, 'char.main').active.map((a) => a.buffId)).toEqual([
      'b.keep',
      'b.leave',
      'b.any',
    ]);
    // At 1000 (switch to char.sub), only b.keep remains
    const st1000 = resolveActiveState(tl, 1000, undefined, 'char.main');
    expect(st1000.activeCharacterId).toBe('char.sub');
    expect(st1000.active.map((a) => a.buffId)).toEqual(['b.keep']);
  });

  it('T16 & T17: beforeHit/afterHit consume and same-ms start vs hit trigger order', () => {
    const data = makeSyntheticData();
    const plugin = makeSyntheticPlugin([makeMod('m.start', 0.5), makeMod('m.hit', 0.2), makeMod('m.cons', 1.0)]);
    const tl: TimelineSpec = {
      version: 1,
      enabled: true,
      durationMs: 5000,
      actions: [
        {
          id: 'a1',
          type: 'damage',
          kind: 'skill',
          characterId: 'char.main',
          startMs: 1000,
          endMs: 1000,
          stepIndex: 0,
          stepActionId: 'act.1',
          occurrence: 0,
          hits: [{ id: 'h1', hitAtMs: 1000 }],
        },
        {
          id: 'a2',
          type: 'damage',
          kind: 'skill',
          characterId: 'char.main',
          startMs: 1000,
          endMs: 1000,
          stepIndex: 0,
          stepActionId: 'act.1',
          occurrence: 1,
          hits: [{ id: 'h2', hitAtMs: 1000 }],
        },
      ],
      buffs: [
        {
          id: 'b.start',
          label: 'OnStart',
          source: { kind: 'manual' },
          target: { kind: 'existing', modifierId: 'm.start' },
          trigger: { kind: 'event', on: { event: 'start', actionId: 'a1' }, durationMs: 2000 },
          refresh: 'refresh',
          switchRule: { mode: 'keep' },
        },
        {
          id: 'b.hit',
          label: 'OnHitA1',
          source: { kind: 'manual' },
          target: { kind: 'existing', modifierId: 'm.hit' },
          trigger: { kind: 'event', on: { event: 'hit', actionId: 'a1' }, durationMs: 2000 },
          refresh: 'refresh',
          switchRule: { mode: 'keep' },
        },
        {
          id: 'b.cons',
          label: 'ConsumedAfterHit',
          source: { kind: 'manual' },
          target: { kind: 'existing', modifierId: 'm.cons' },
          trigger: { kind: 'window', startMs: 0, endMs: 4000 },
          refresh: 'refresh',
          switchRule: { mode: 'keep' },
          consume: { on: { event: 'hit' }, amount: 1, timing: 'afterHit' },
        },
      ],
    };

    const res = evaluateTimeline(plugin, data, makeBaseInput({ timeline: tl }));
    expect(res.ok).toBe(true);
    // a1 hit at 1000: gets m.start (+0.5) and m.cons (+1.0), NOT m.hit -> bonus 2.5 -> 3000 * 2.5 = 7500
    // a2 hit at 1000: m.cons consumed after a1, m.hit triggered by a1 -> gets m.start (+0.5) + m.hit (+0.2) -> bonus 1.7 -> 3000 * 1.7 = 5100
    expect(res.actions[0]!.damage.expected).toBeCloseTo(7500, 10);
    expect(res.actions[1]!.damage.expected).toBeCloseTo(5100, 10);
  });

  it('T18: t = durationMs executes endOn.atMs, natural expiry, action end, discards all triggers at/beyond D, and closes cycle', () => {
    const tl: TimelineSpec = {
      version: 1,
      enabled: true,
      durationMs: 3000,
      actions: [
        { id: 't1', type: 'trigger', kind: 'custom', characterId: 'char.main', startMs: 1000, endMs: 3000 },
      ],
      buffs: [
        {
          id: 'b.zeroAtEnd',
          label: 'ZeroDelayAtD',
          source: { kind: 'manual' },
          target: { kind: 'track' },
          trigger: { kind: 'event', on: { event: 'end', actionId: 't1' }, delayMs: 0, durationMs: 1000 },
          refresh: 'refresh',
          stacking: { maxStacks: 1, increment: 1 },
          decay: { kind: 'all' },
          switchRule: { mode: 'keep' },
        },
        {
          id: 'b.delayBeyond',
          label: 'DelayBeyondD',
          source: { kind: 'manual' },
          target: { kind: 'track' },
          trigger: { kind: 'event', on: { event: 'start', actionId: 't1' }, delayMs: 2500, durationMs: 1000 },
          refresh: 'refresh',
          stacking: { maxStacks: 1, increment: 1 },
          decay: { kind: 'all' },
          switchRule: { mode: 'keep' },
        },
        {
          id: 'b.endAtD',
          label: 'EndAtD',
          source: { kind: 'manual' },
          target: { kind: 'track' },
          trigger: { kind: 'window', startMs: 0, endMs: 3000 },
          refresh: 'refresh',
          stacking: { maxStacks: 1, increment: 1 },
          decay: { kind: 'all' },
          endOn: [{ kind: 'at', atMs: 3000 }],
          switchRule: { mode: 'keep' },
        },
        {
          id: 'b.cycleClose',
          label: 'ActiveUntilClose',
          source: { kind: 'manual' },
          target: { kind: 'track' },
          trigger: { kind: 'at', timesMs: [500], durationMs: 5000 },
          refresh: 'refresh',
          stacking: { maxStacks: 1, increment: 1 },
          decay: { kind: 'all' },
          switchRule: { mode: 'keep' },
        },
      ],
    };

    const data = makeSyntheticData();
    const plugin = makeSyntheticPlugin();
    const res = evaluateTimeline(plugin, data, makeBaseInput({ timeline: tl }));
    expect(res.ok).toBe(true);
    expect(res.issues.filter((i) => i.code === 'timeline.event-beyond-end')).toHaveLength(2);
    expect(resolveActiveState(tl, 3000, undefined, 'char.main').active).toEqual([]);
    const cycleSeg = res.segments.find((s) => s.buffId === 'b.cycleClose');
    expect(cycleSeg).toEqual({
      buffId: 'b.cycleClose',
      startMs: 500,
      endMs: 3000,
      stacks: 1,
      endReason: 'cycleEnd',
    });
  });

  it('T19, T20, T22, T23, T28: count=6, split hits, toggleMode, tempModifiers, DPS & empty actions', () => {
    const data = makeSyntheticData();
    const globalMod = makeMod('m.g', 0.5, { toggle: 'tog.g' });
    const tempMod = makeMod('m.t', 0.25);
    const plugin = makeSyntheticPlugin([globalMod]);

    // Empty actions -> total 0, dps 0
    const emptyRes = evaluateTimeline(
      plugin,
      data,
      makeBaseInput({
        timeline: { version: 1, enabled: true, durationMs: 4000, actions: [], buffs: [] },
      }),
    );
    expect(emptyRes.ok).toBe(true);
    expect(emptyRes.total).toEqual({ noCrit: 0, crit: 0, expected: 0 });
    expect(emptyRes.dps).toEqual({ noCrit: 0, crit: 0, expected: 0 });

    // Split hits + toggleMode override + tempModifier binding
    const tl: TimelineSpec = {
      version: 1,
      enabled: true,
      durationMs: 4000,
      actions: [
        {
          id: 'a1',
          type: 'damage',
          kind: 'skill',
          characterId: 'char.main',
          startMs: 1000,
          endMs: 2000,
          stepIndex: 0,
          stepActionId: 'act.1',
          occurrence: 0,
          hits: [
            { id: 'h1', hitAtMs: 1000, hitLabel: 'h1' },
            { id: 'h2', hitAtMs: 1500, hitLabel: 'h2' },
          ],
        },
      ],
      buffs: [
        {
          id: 'b.override',
          label: 'OverrideToggle',
          source: { kind: 'manual' },
          target: { kind: 'existing', modifierId: 'm.g', toggleMode: 'override' },
          trigger: { kind: 'window', startMs: 1000, endMs: 1200 },
          refresh: 'refresh',
          switchRule: { mode: 'keep' },
        },
        {
          id: 'b.temp',
          label: 'TempStep0',
          source: { kind: 'manual' },
          target: { kind: 'existing', modifierId: 'm.t', stepIndex: 0 },
          trigger: { kind: 'window', startMs: 1400, endMs: 1600 },
          refresh: 'refresh',
          switchRule: { mode: 'keep' },
        },
      ],
    };
    const inp = makeBaseInput({
      rotation: {
        name: 'rot',
        steps: [
          {
            action: { id: 'act.1', skillId: 'skill.single', skillLevel: 10 },
            count: 1,
            toggles: [], // tog.g NOT enabled, so only override makes m.g apply!
            tempModifiers: [tempMod],
          },
        ],
      },
      timeline: tl,
    });
    const res = evaluateTimeline(plugin, data, inp);
    expect(res.ok).toBe(true);
    expect(res.issues.some((i) => i.code === 'timeline.split-hits')).toBe(true);
    // h1 (mv=1.0) at 1000: m.g (+0.5) active via override -> 1000 * 1.0 * 1.5 = 1500
    // h2 (mv=2.0) at 1500: m.t (+0.25) active -> 1000 * 2.0 * 1.25 = 2500
    expect(res.actions[0]!.hits[0]!.damage.expected).toBeCloseTo(1500, 10);
    expect(res.actions[0]!.hits[1]!.damage.expected).toBeCloseTo(2500, 10);
    expect(res.total?.expected).toBeCloseTo(4000, 10);
    expect(res.dps?.expected).toBeCloseTo(1000, 10); // 4000 / 4.0s
  });

  it('T26 & T34: §5.3 truth table for F52-F56 (explicit, uncertain, policy, invalid policy)', () => {
    const data = makeSyntheticData();
    const plugin = makeSyntheticPlugin();

    // Case 1: explicit value, NOT uncertain, invalid policy -> uses explicit, NO unverified, NO policy-invalid
    const tlExplicit: TimelineSpec = {
      version: 1,
      enabled: true,
      durationMs: 3000,
      actions: [
        {
          id: 'a1',
          type: 'damage',
          kind: 'skill',
          characterId: 'char.main',
          startMs: 1000,
          endMs: 1500,
          stepIndex: 0,
          stepActionId: 'act.1',
          occurrence: 0,
          hits: [{ id: 'h1', hitAtMs: 1200 }],
        },
      ],
      buffs: [],
    };
    const r1 = evaluateTimeline(
      plugin,
      data,
      makeBaseInput({ timeline: tlExplicit, policies: { timelineHitTiming: 'bogus' } }),
    );
    expect(r1.ok).toBe(true);
    expect(r1.unverified).toEqual([]);
    expect(r1.issues.some((i) => i.code === 'timeline.policy-invalid')).toBe(false);

    // Case 2: explicit value WITH uncertain: ['hitTiming'], policy='error' -> succeeds, reports F52 with explicit value
    const tlUncertain: TimelineSpec = {
      ...tlExplicit,
      actions: [{ ...(tlExplicit.actions[0] as Extract<TimelineSpec['actions'][number], { type: 'damage' }>), uncertain: ['hitTiming'] }],
    };
    const r2 = evaluateTimeline(
      plugin,
      data,
      makeBaseInput({ timeline: tlUncertain, policies: { timelineHitTiming: 'error' } }),
    );
    expect(r2.ok).toBe(true);
    expect(r2.unverified).toHaveLength(1);
    expect(r2.unverified[0]!.ref).toBe('F52');
    expect(r2.unverified[0]!.value).toBe('1200');

    // Case 3: omitted hitAtMs + invalid policy -> warns timeline.policy-invalid + falls back to default 'error' -> timeline.unresolved
    const tlOmitted: TimelineSpec = {
      ...tlExplicit,
      actions: [
        {
          ...(tlExplicit.actions[0] as Extract<TimelineSpec['actions'][number], { type: 'damage' }>),
          hits: [{ id: 'h1' }],
        },
      ],
    };
    const r3 = evaluateTimeline(
      plugin,
      data,
      makeBaseInput({ timeline: tlOmitted, policies: { timelineHitTiming: 'bogus' } }),
    );
    expect(r3.ok).toBe(false);
    expect(r3.issues.some((i) => i.code === 'timeline.policy-invalid')).toBe(true);
    expect(r3.issues.some((i) => i.code === 'timeline.unresolved')).toBe(true);

    // Case 4: omitted hitAtMs + policy='actionStart' -> succeeds, uses startMs=1000, reports F52
    const r4 = evaluateTimeline(
      plugin,
      data,
      makeBaseInput({ timeline: tlOmitted, policies: { timelineHitTiming: 'actionStart' } }),
    );
    expect(r4.ok).toBe(true);
    expect(r4.actions[0]!.hits[0]!.hitAtMs).toBe(1000);
    expect(r4.unverified[0]!.ref).toBe('F52');
    expect(r4.unverified[0]!.value).toBe('actionStart');
  });

  it('T27: pure evaluation on deeply frozen input produces identical output twice', () => {
    const data = makeSyntheticData();
    const plugin = makeSyntheticPlugin();
    const input = deepFreeze(
      makeBaseInput({
        timeline: {
          version: 1,
          enabled: true,
          durationMs: 3000,
          actions: [
            {
              id: 'a1',
              type: 'damage',
              kind: 'skill',
              characterId: 'char.main',
              startMs: 500,
              endMs: 1000,
              stepIndex: 0,
              stepActionId: 'act.1',
              occurrence: 0,
              hits: [{ id: 'h1', hitAtMs: 700 }],
            },
          ],
          buffs: [],
        },
      }),
    );
    const out1 = evaluateBuild(plugin, data, input);
    const out2 = evaluateBuild(plugin, data, input);
    expect(out1).toEqual(out2);
  });

  it('T25, T29, T36, T39: invalid refs, action.conflict at entry, stacks.max=0, and hit failure empties result', () => {
    const data = makeSyntheticData();
    const zeroMaxMod = makeMod('m.zero', 0.1, { stacks: { max: 0, default: 0 } });
    const plugin = makeSyntheticPlugin([zeroMaxMod]);

    // T36: action exclusivity conflict on direct evaluateBuild / evaluateTimeline
    const conflictInput = makeBaseInput({
      rotation: {
        name: 'bad',
        steps: [
          {
            action: { id: 'act.1', skillId: 'skill.single', effectId: 'eff.dot', skillLevel: 10 },
            count: 1,
            toggles: [],
          },
        ],
      },
      timeline: { version: 1, enabled: true, durationMs: 3000, actions: [], buffs: [] },
    });
    const evBuild = evaluateBuild(plugin, data, conflictInput);
    expect(evBuild.mode).toBe('timeline');
    if (evBuild.mode === 'timeline') {
      expect(evBuild.result.ok).toBe(false);
      expect(evBuild.result.total).toBeNull();
      expect(evBuild.result.issues.some((i) => i.code === 'action.conflict')).toBe(true);
    }

    // T39: modifier stacks.max = 0 -> timeline.stack-config
    const rZero = evaluateTimeline(
      plugin,
      data,
      makeBaseInput({
        timeline: {
          version: 1,
          enabled: true,
          durationMs: 3000,
          actions: [],
          buffs: [
            {
              id: 'b.zero',
              label: 'Zero',
              source: { kind: 'manual' },
              target: { kind: 'existing', modifierId: 'm.zero' },
              trigger: { kind: 'window', startMs: 0, endMs: 1000 },
              refresh: 'refresh',
              switchRule: { mode: 'keep' },
            },
          ],
        },
      }),
    );
    expect(rZero.ok).toBe(false);
    expect(rZero.issues.some((i) => i.code === 'timeline.stack-config')).toBe(true);

    // T29: dynamic effect 0 stacks at hit -> whole result fails with empty arrays and null total
    const effInput = makeBaseInput({
      rotation: {
        name: 'eff',
        steps: [
          {
            action: { id: 'act.eff', effectId: 'eff.dot', skillLevel: 1 },
            count: 1,
            toggles: [],
          },
        ],
      },
      timeline: {
        version: 1,
        enabled: true,
        durationMs: 3000,
        actions: [
          {
            id: 'a.eff',
            type: 'damage',
            kind: 'effect',
            characterId: 'char.main',
            startMs: 500,
            endMs: 500,
            stepIndex: 0,
            stepActionId: 'act.eff',
            occurrence: 0,
            hits: [{ id: 'h1', hitAtMs: 500 }],
            effectStackTrackId: 'trk.1',
          },
        ],
        buffs: [
          {
            id: 'trk.1',
            label: 'Track',
            source: { kind: 'manual' },
            target: { kind: 'track' },
            trigger: { kind: 'window', startMs: 1000, endMs: 2000 },
            refresh: 'refresh',
            stacking: { maxStacks: 3, increment: 2 },
            decay: { kind: 'all' },
            switchRule: { mode: 'keep' },
          },
        ],
      },
    });
    const rFail = evaluateTimeline(plugin, data, effInput);
    expect(rFail.ok).toBe(false);
    expect(rFail.total).toBeNull();
    expect(rFail.dps).toBeNull();
    expect(rFail.actions).toEqual([]);
    expect(rFail.issues.some((i) => i.code === 'base.stacks-missing')).toBe(true);

    // Same build with hit inside [1000, 2000) -> 2 stacks -> succeeds (250 damage)!
    const effOkInput = {
      ...effInput,
      timeline: {
        ...effInput.timeline!,
        actions: [
          {
            ...(effInput.timeline!.actions[0] as Extract<TimelineSpec['actions'][number], { type: 'damage' }>),
            startMs: 1500,
            endMs: 1500,
            hits: [{ id: 'h1', hitAtMs: 1500 }],
          },
        ],
      },
    };
    const rEffOk = evaluateTimeline(plugin, data, effOkInput);
    expect(rEffOk.ok).toBe(true);
    expect(rEffOk.total?.expected).toBeCloseTo(250, 10);

    // Same build with enabled: false -> static mode still reports base.stacks-missing!
    const effStatic = evaluateBuild(plugin, data, {
      ...effOkInput,
      timeline: { ...effOkInput.timeline, enabled: false },
    });
    expect(effStatic.mode).toBe('static');
    if (effStatic.mode === 'static') {
      expect(effStatic.result.ok).toBe(false);
      expect(effStatic.result.issues.some((i) => i.code === 'base.stacks-missing')).toBe(true);
    }
  });

  it('T37: exact 50,000 event cap passes and 50,001 fails with timeline.limit; 32 MiB serialized result cap fails with timeline.limit', () => {
    // 100 buffs x 250 explicit triggers x (1 trigger + 1 expiry) = 50,000 events exact
    const times250 = Array.from({ length: 250 }, (_, i) => i * 10);
    const buffs100 = Array.from({ length: 100 }, (_, i) => ({
      id: `b${i}`,
      label: `B${i}`,
      source: { kind: 'manual' as const },
      target: { kind: 'track' as const },
      trigger: { kind: 'at' as const, timesMs: times250, durationMs: 5 },
      refresh: 'refresh' as const,
      stacking: { maxStacks: 1, increment: 1 },
      decay: { kind: 'all' as const },
      switchRule: { mode: 'keep' as const },
    }));
    const tl50k: TimelineSpec = {
      version: 1,
      enabled: true,
      durationMs: 10_000,
      actions: [],
      buffs: buffs100,
    };
    const c50k = compileTimeline(tl50k, undefined, 'char.main');
    expect(c50k.issues.some((i) => i.level === 'error')).toBe(false);

    // Add 1 switch action -> 50,001 events -> immediately timeline.limit
    const tl50kPlus1: TimelineSpec = {
      ...tl50k,
      actions: [{ id: 'sw1', type: 'switch', characterId: 'char.main', startMs: 9000, endMs: 9000 }],
    };
    const c50k1 = compileTimeline(tl50kPlus1, undefined, 'char.main');
    expect(c50k1.issues).toHaveLength(1);
    expect(c50k1.issues[0]!.code).toBe('timeline.limit');
    expect(c50k1.issues[0]!.message).toContain('50000');

    // 32 MiB UTF-8 serialized TimelineResult cap
    const data = makeSyntheticData();
    const plugin = makeSyntheticPlugin();
    const bigCustomMods = Array.from({ length: 150 }, (_, i) =>
      makeMod(`m.big.${i}`, 0.001, { label: 'L'.repeat(450) }),
    );
    const bigInput = makeBaseInput({
      rotation: {
        name: 'big',
        steps: [
          {
            action: { id: 'act.1', skillId: 'skill.single', skillLevel: 10 },
            count: 400,
            toggles: [],
          },
        ],
      },
      customModifiers: bigCustomMods,
      timeline: {
        version: 1,
        enabled: true,
        durationMs: 10_000,
        actions: Array.from({ length: 400 }, (_, i) => ({
          id: `a${i}`,
          type: 'damage',
          kind: 'skill',
          characterId: 'char.main',
          startMs: i * 10,
          endMs: i * 10,
          stepIndex: 0,
          stepActionId: 'act.1',
          occurrence: i,
          hits: [{ id: 'h1', hitAtMs: i * 10 }],
        })),
        buffs: [],
      },
    });
    const rBig = evaluateTimeline(plugin, data, bigInput);
    expect(rBig.ok).toBe(false);
    expect(rBig.total).toBeNull();
    expect(rBig.dps).toBeNull();
    expect(rBig.actions).toEqual([]);
    expect(rBig.issues.some((i) => i.code === 'timeline.limit')).toBe(true);
  });

  it('T40: 200 customModifiers + manual buffs succeed in projected copy (<=400) without mutating input', () => {
    const data = makeSyntheticData();
    const plugin = makeSyntheticPlugin();
    const custom200 = Array.from({ length: 200 }, (_, i) => makeMod(`m.c.${i}`, 0.001));
    const input = makeBaseInput({
      customModifiers: custom200,
      timeline: {
        version: 1,
        enabled: true,
        durationMs: 3000,
        actions: [
          {
            id: 'a1',
            type: 'damage',
            kind: 'skill',
            characterId: 'char.main',
            startMs: 500,
            endMs: 500,
            stepIndex: 0,
            stepActionId: 'act.1',
            occurrence: 0,
            hits: [{ id: 'h1', hitAtMs: 500 }],
          },
        ],
        buffs: [
          {
            id: 'b.man',
            label: 'Manual',
            source: { kind: 'manual' },
            target: { kind: 'manual', modifier: makeMod('m.manual.1', 0.5) },
            trigger: { kind: 'window', startMs: 0, endMs: 2000 },
            refresh: 'refresh',
            switchRule: { mode: 'keep' },
          },
        ],
      },
    });
    const res = evaluateTimeline(plugin, data, input);
    expect(res.ok).toBe(true);
    expect(input.customModifiers).toHaveLength(200);
    // 200 * 0.001 + 0.5 = 0.7 -> bonus = 1.7 -> 3000 * 1.7 = 5100
    expect(res.total?.expected).toBeCloseTo(5100, 10);
  });

  it('T08: equivalent timeline single-hit damage matches static evaluate exactly', () => {
    const data = makeSyntheticData();
    const plugin = makeSyntheticPlugin([makeMod('m.base', 0.35)]);
    const baseInput = makeBaseInput({
      rotation: {
        name: 'eq',
        steps: [
          { action: { id: 'act.1', skillId: 'skill.single', skillLevel: 10 }, count: 1, toggles: [] },
        ],
      },
    });
    const staticRes = evaluate(plugin, data, baseInput);
    const tlRes = evaluateTimeline(plugin, data, {
      ...baseInput,
      timeline: {
        version: 1,
        enabled: true,
        durationMs: 2000,
        actions: [
          {
            id: 'a1',
            type: 'damage',
            kind: 'skill',
            characterId: 'char.main',
            startMs: 500,
            endMs: 500,
            stepIndex: 0,
            stepActionId: 'act.1',
            occurrence: 0,
            hits: [{ id: 'h1', hitAtMs: 500 }],
          },
        ],
        buffs: [],
      },
    });
    expect(tlRes.ok).toBe(true);
    expect(tlRes.actions[0]!.hits[0]!.damage).toEqual(staticRes.steps[0]!.single);
    expect(tlRes.total?.expected).toBe(staticRes.totalExpected);
  });
});
