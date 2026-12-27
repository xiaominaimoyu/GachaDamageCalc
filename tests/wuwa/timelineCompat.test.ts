import { describe, expect, it } from 'vitest';
import { evaluate, evaluateBuild, evaluateTimeline } from '../../src/engine';
import { wuwaPlugin } from '../../src/games/wuwa/plugin';
import * as sc from '../../src/games/wuwa/scenario';
import { calcInputSchema, exportBuild, importBuild } from '../../src/schema';
import type { CalcInput, TimelineSpec } from '../../src/schema';

function build174Scenarios(dv: string): { key: string; input: CalcInput }[] {
  const base4 = sc.jinhsiStep4Defaults();
  const variants: Record<string, CalcInput> = {
    step4: sc.jinhsiStep4Rotation(dv),
  };
  for (const hit of ['bingxing', 'yiri', 'liberation1', 'liberation2'] as const) {
    for (const mvStructure of ['A', 'B'] as const) {
      for (const spectroPreset of ['P44', 'P54'] as const) {
        for (const s5 of ['mul', 'add'] as const) {
          variants[`jin.${hit}.${mvStructure}.${spectroPreset}.${s5}`] = sc.jinhsiInput(dv, {
            ...base4,
            hit,
            mvStructure,
            spectroPreset,
            s5,
          });
        }
      }
    }
  }
  const h5 = sc.hsinStep5Defaults();
  for (const hit of ['h1', 'h2', 'h3', 'h4', 'h5', 'h6'] as const) {
    for (const mvStructure of ['A', 'B'] as const) {
      for (const unisonZone of ['final', 'amplify'] as const) {
        variants[`hsin.${hit}.${mvStructure}.${unisonZone}`] = sc.hsinInput(dv, {
          ...h5,
          hit,
          mvStructure,
          unisonZone,
        });
      }
    }
  }
  variants['jin.s2'] = sc.jinhsiInput(dv, sc.jinhsiStep2Defaults());

  const list: { key: string; input: CalcInput }[] = [];
  for (const [k, inp] of Object.entries(variants)) {
    for (const s6 of [undefined, 'double', 'single'] as const) {
      const input: CalcInput = {
        ...inp,
        policies: { ...(inp.policies ?? {}), ...(s6 ? { s6Double: s6 } : {}) },
      };
      list.push({ key: `${k}|${s6}`, input });
    }
  }
  return list;
}

describe('timeline static compatibility & wuwa integration', () => {
  it('T01, T02, T03: all 174 scenarios match evaluate byte-for-byte with omitted, undefined, disabled timeline and invalid timeline policies', async () => {
    const data = await wuwaPlugin.loadData();
    const scenarios = build174Scenarios(data.manifest.dataVersion);
    expect(scenarios).toHaveLength(174);

    const disabledTimeline: TimelineSpec = {
      version: 1,
      enabled: false,
      durationMs: 10_000,
      actions: [],
      buffs: [],
    };

    for (const { key, input } of scenarios) {
      const baseline = evaluate(wuwaPlugin, data, input);

      // Omitted timeline via evaluateBuild
      const evOmitted = evaluateBuild(wuwaPlugin, data, input);
      expect(evOmitted.mode, key).toBe('static');
      if (evOmitted.mode === 'static') {
        expect(evOmitted.result, key).toEqual(baseline);
      }

      // Explicit timeline: undefined
      const evUndef = evaluateBuild(wuwaPlugin, data, { ...input, timeline: undefined });
      expect(evUndef.mode, key).toBe('static');
      if (evUndef.mode === 'static') {
        expect(evUndef.result, key).toEqual(baseline);
      }

      // Disabled timeline (enabled: false)
      const evDisabled = evaluateBuild(wuwaPlugin, data, { ...input, timeline: disabledTimeline });
      expect(evDisabled.mode, key).toBe('static');
      if (evDisabled.mode === 'static') {
        expect(evDisabled.result, key).toEqual(baseline);
      }

      // Schema parse does not inject a `timeline` key on old inputs
      const parsed = calcInputSchema.safeParse(input);
      expect(parsed.success, key).toBe(true);
      if (parsed.success) {
        expect('timeline' in parsed.data, key).toBe(false);
      }
    }

    // T03: static mode ignores invalid timeline policy keys without new warnings
    const sample = scenarios[0]!.input;
    const baseStatic = evaluate(wuwaPlugin, data, sample);
    const withInvalidTlPolicies = evaluateBuild(wuwaPlugin, data, {
      ...sample,
      policies: {
        ...(sample.policies ?? {}),
        timelineHitTiming: 'invalid-val',
        timelineRefresh: 123,
      },
    });
    expect(withInvalidTlPolicies.mode).toBe('static');
    if (withInvalidTlPolicies.mode === 'static') {
      expect(withInvalidTlPolicies.result).toEqual(baseStatic);
    }

    // Roundtrip check on step4
    const rt = importBuild(exportBuild(sample));
    expect(rt.ok).toBe(true);
    if (rt.ok) {
      expect('timeline' in rt.value.input).toBe(false);
    }
  });

  it('T08: equivalent timeline on wuwa step4 rotation matches every step single damage exactly', async () => {
    const data = await wuwaPlugin.loadData();
    const base = sc.jinhsiStep4Rotation(data.manifest.dataVersion);
    const staticRes = evaluate(wuwaPlugin, data, base);
    expect(staticRes.ok).toBe(true);

    const actions: TimelineSpec['actions'] = [];
    let t = 0;
    for (let sIdx = 0; sIdx < base.rotation.steps.length; sIdx++) {
      const step = base.rotation.steps[sIdx]!;
      for (let occ = 0; occ < step.count; occ++) {
        actions.push({
          id: `a_${sIdx}_${occ}`,
          type: 'damage',
          kind: 'skill',
          characterId: base.main.characterId,
          startMs: t,
          endMs: t + 100,
          stepIndex: sIdx,
          stepActionId: step.action.id,
          occurrence: occ,
          hits: [{ id: 'h1', hitAtMs: t + 50 }],
        });
        t += 200;
      }
    }

    const tlRes = evaluateTimeline(wuwaPlugin, data, {
      ...base,
      timeline: {
        version: 1,
        enabled: true,
        durationMs: Math.max(t + 1000, 5000),
        actions,
        buffs: [],
      },
    });
    expect(tlRes.ok).toBe(true);
    for (const ar of tlRes.actions) {
      for (const hr of ar.hits) {
        expect(hr.damage).toEqual(staticRes.steps[hr.stepIndex]!.single);
      }
    }
  });

  it('T21: real wuwa effect step dynamic stack validation lifecycle (§2.8.1)', async () => {
    const data = await wuwaPlugin.loadData();
    const effectId = Object.keys(data.effects ?? {})[0];
    expect(effectId).toBeDefined();
    const effect = data.effects![effectId!]!;
    const validStack = effect.stackBase.points[0]!.stacks;
    const base = sc.jinhsiInput(data.manifest.dataVersion, sc.jinhsiStep4Defaults());

    // 1. Fully dynamic effect step with NO static stacks -> succeeds in timeline, fails in static
    const dynInput: CalcInput = {
      ...base,
      rotation: {
        name: 'eff-dyn',
        steps: [
          {
            action: { id: 'act.eff', effectId: effect.id, skillLevel: 1 },
            count: 1,
            toggles: [],
          },
        ],
      },
      timeline: {
        version: 1,
        enabled: true,
        durationMs: 5000,
        actions: [
          {
            id: 'a.eff',
            type: 'damage',
            kind: 'effect',
            characterId: base.main.characterId,
            startMs: 1000,
            endMs: 1000,
            stepIndex: 0,
            stepActionId: 'act.eff',
            occurrence: 0,
            hits: [{ id: 'h1', hitAtMs: 1000 }],
            effectStackTrackId: 'trk.eff',
          },
        ],
        buffs: [
          {
            id: 'trk.eff',
            label: 'Effect Track',
            source: { kind: 'manual' },
            target: { kind: 'track' },
            trigger: { kind: 'window', startMs: 500, endMs: 2000 },
            refresh: 'refresh',
            stacking: { maxStacks: 10, increment: validStack },
            decay: { kind: 'all' },
            switchRule: { mode: 'keep' },
          },
        ],
      },
    };

    const rDynOk = evaluateTimeline(wuwaPlugin, data, dynInput);
    expect(rDynOk.ok).toBe(true);
    expect(rDynOk.total!.expected).toBeGreaterThan(0);

    // Same build with enabled: false -> static mode fails with base.stacks-missing
    const rStaticFail = evaluateBuild(wuwaPlugin, data, {
      ...dynInput,
      timeline: { ...dynInput.timeline!, enabled: false },
    });
    expect(rStaticFail.mode).toBe('static');
    if (rStaticFail.mode === 'static') {
      expect(rStaticFail.result.ok).toBe(false);
      expect(rStaticFail.result.issues.some((i) => i.code === 'base.stacks-missing')).toBe(true);
    }

    // 2. Fully dynamic step with unrecorded static stacks (99) -> deferred & succeeds in timeline
    const rUnrecStatic = evaluateTimeline(wuwaPlugin, data, {
      ...dynInput,
      rotation: {
        name: 'eff-dyn-99',
        steps: [
          {
            action: { id: 'act.eff', effectId: effect.id, skillLevel: 1, stacks: 99 },
            count: 1,
            toggles: [],
          },
        ],
      },
    });
    expect(rUnrecStatic.ok).toBe(true);

    // 3. Mixed binding (one bound to track, one unbound) without static stacks -> entry base.stacks-missing
    const rMixed = evaluateTimeline(wuwaPlugin, data, {
      ...dynInput,
      rotation: {
        name: 'eff-mixed',
        steps: [
          {
            action: { id: 'act.eff', effectId: effect.id, skillLevel: 1 },
            count: 2,
            toggles: [],
          },
        ],
      },
      timeline: {
        ...dynInput.timeline!,
        actions: [
          dynInput.timeline!.actions[0]!,
          {
            id: 'a.eff.2',
            type: 'damage',
            kind: 'effect',
            characterId: base.main.characterId,
            startMs: 1200,
            endMs: 1200,
            stepIndex: 0,
            stepActionId: 'act.eff',
            occurrence: 1,
            hits: [{ id: 'h1', hitAtMs: 1200 }],
          },
        ],
      },
    });
    expect(rMixed.ok).toBe(false);
    expect(rMixed.issues.some((i) => i.code === 'base.stacks-missing')).toBe(true);
  });
});
