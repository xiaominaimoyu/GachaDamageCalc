import { describe, expect, it } from 'vitest';
import {
  BUILD_FILE_KIND,
  BUILD_FILE_SCHEMA_VERSION,
  MAX_IMPORT_BYTES,
  exportBuild,
  exportBuildChecked,
  importBuild,
  invalidateEventMatchAction,
  invalidateEventMatchHit,
  validateTimelineStructure,
} from '../../src/schema';
import type { CalcInput, TimelineSpec } from '../../src/schema';

function makeBaseInput(): CalcInput {
  return {
    gameId: 'test',
    dataVersion: '1.0',
    main: {
      characterId: 'char.a',
      level: 90,
      chain: 0,
      weaponId: 'wpn.a',
      weaponLevel: 90,
      refine: 1,
      echoes: [],
    },
    teammates: [],
    enemy: { level: 90, res: { electro: 0.1 } },
    rotation: {
      name: 'rot',
      steps: [
        {
          action: { id: 'act.1', skillId: 'skill.1', skillLevel: 10 },
          count: 1,
          toggles: [],
        },
      ],
    },
    customModifiers: [],
  };
}

function makeValidTimeline(): TimelineSpec {
  return {
    version: 1,
    enabled: true,
    durationMs: 10_000,
    actions: [
      {
        id: 'a1',
        type: 'damage',
        kind: 'skill',
        characterId: 'char.a',
        startMs: 1000,
        endMs: 2000,
        stepIndex: 0,
        stepActionId: 'act.1',
        occurrence: 0,
        hits: [{ id: 'h1', hitAtMs: 1500 }],
      },
    ],
    buffs: [
      {
        id: 'b1',
        label: 'Window Buff',
        source: { kind: 'manual' },
        target: { kind: 'track' },
        trigger: { kind: 'window', startMs: 500, endMs: 5000 },
        refresh: 'refresh',
        stacking: { maxStacks: 5, increment: 1 },
        decay: { kind: 'all' },
        switchRule: { mode: 'keep' },
      },
    ],
  };
}

function wrapBuild(input: unknown): string {
  return JSON.stringify({
    kind: BUILD_FILE_KIND,
    schemaVersion: BUILD_FILE_SCHEMA_VERSION,
    input,
  });
}

describe('timeline schema persistence & validation', () => {
  it('T04: old build without timeline imports without adding timeline key and re-exports identically', () => {
    const base = makeBaseInput();
    const exported1 = exportBuild(base);
    const imported = importBuild(exported1);
    expect(imported.ok).toBe(true);
    if (!imported.ok) return;
    expect('timeline' in imported.value.input).toBe(false);
    expect(exportBuild(imported.value.input)).toBe(exported1);
  });

  it('T05: timeline build round-trips identically on repeated import/export', () => {
    const input: CalcInput = { ...makeBaseInput(), timeline: makeValidTimeline() };
    const text1 = exportBuild(input);
    const imp1 = importBuild(text1);
    expect(imp1.ok).toBe(true);
    if (!imp1.ok) return;
    const text2 = exportBuild(imp1.value.input);
    const imp2 = importBuild(text2);
    expect(imp2.ok).toBe(true);
    if (!imp2.ok) return;
    expect(exportBuild(imp2.value.input)).toBe(text1);
    expect(text2).toBe(text1);
  });

  it('T06: rejects timeline: null, unknown field, unknown version, forbidden key, and >256 KiB', () => {
    const nullTl = importBuild(wrapBuild({ ...makeBaseInput(), timeline: null }));
    expect(nullTl.ok).toBe(false);
    if (!nullTl.ok) {
      expect(nullTl.code).toBe('schema');
      expect(nullTl.message).toContain('timeline.schema');
    }

    const unknownField = importBuild(
      wrapBuild({ ...makeBaseInput(), timeline: { ...makeValidTimeline(), extraKey: 1 } }),
    );
    expect(unknownField.ok).toBe(false);
    if (!unknownField.ok) expect(unknownField.message).toContain('timeline.schema');

    const badVer = importBuild(
      wrapBuild({ ...makeBaseInput(), timeline: { ...makeValidTimeline(), version: 2 } }),
    );
    expect(badVer.ok).toBe(false);
    if (!badVer.ok) expect(badVer.message).toContain('timeline.schema');

    const forbidden = importBuild(
      `{"kind":"${BUILD_FILE_KIND}","schemaVersion":1,"input":{"__proto__":{}}}`,
    );
    expect(forbidden.ok).toBe(false);
    if (!forbidden.ok) expect(forbidden.code).toBe('forbidden-key');

    // exportBuildChecked blocks > 256 KiB and allows <= 256 KiB
    const hugeBuffs = Array.from({ length: 200 }, (_, i) => ({
      id: `b${i}`,
      label: 'x'.repeat(500),
      source: { kind: 'manual' as const },
      target: { kind: 'track' as const },
      trigger: { kind: 'window' as const, startMs: 0, endMs: 1000 },
      refresh: 'refresh' as const,
      stacking: { maxStacks: 5, increment: 1 },
      decay: { kind: 'all' as const },
      switchRule: { mode: 'keep' as const },
      sources: Array.from({ length: 5 }, () => ({
        kind: 'ingame' as const,
        accessedAt: '2026-12-27',
        note: 'n'.repeat(250),
      })),
    }));
    const hugeInput: CalcInput = {
      ...makeBaseInput(),
      timeline: { version: 1, enabled: true, durationMs: 10_000, actions: [], buffs: hugeBuffs },
    };
    const checked = exportBuildChecked(hugeInput);
    expect(checked.ok).toBe(false);
    if (!checked.ok) expect(checked.code).toBe('too-large');

    // Exact 256 KiB check on exportBuildChecked using a normal build
    const smallChecked = exportBuildChecked(makeBaseInput());
    expect(smallChecked.ok).toBe(true);
    if (smallChecked.ok) {
      expect(new TextEncoder().encode(smallChecked.text).length).toBeLessThanOrEqual(MAX_IMPORT_BYTES);
    }
  });

  it('T24 & T38: deterministic error codes for missing required time, >3,600,000 ms, duration 0, negative and fractional ms', () => {
    const missingStart = validateTimelineStructure({
      ...makeValidTimeline(),
      actions: [
        {
          id: 'a1',
          type: 'switch',
          characterId: 'char.a',
          endMs: 1000,
        },
      ],
    });
    expect(missingStart[0]?.code).toBe('timeline.schema');

    const overLimit = validateTimelineStructure({
      ...makeValidTimeline(),
      durationMs: 3_600_001,
    });
    expect(overLimit.some((i) => i.code === 'timeline.limit')).toBe(true);

    const zeroDuration = validateTimelineStructure({
      ...makeValidTimeline(),
      durationMs: 0,
    });
    expect(zeroDuration.some((i) => i.code === 'timeline.duration-invalid')).toBe(true);

    const negTime = validateTimelineStructure({
      ...makeValidTimeline(),
      actions: [
        {
          id: 'a1',
          type: 'switch',
          characterId: 'char.a',
          startMs: -1,
          endMs: -1,
        },
      ],
    });
    expect(negTime.some((i) => i.code === 'timeline.time-invalid')).toBe(true);

    const fracMs = validateTimelineStructure({
      ...makeValidTimeline(),
      durationMs: 1000.5,
    });
    expect(fracMs.some((i) => i.code === 'timeline.time-invalid')).toBe(true);
  });

  it('T31: invalidated reference markers pass structure validation, persist on import/export, and reject illegal combinations', () => {
    const tlWithDeleted: TimelineSpec = {
      version: 1,
      enabled: true,
      durationMs: 10_000,
      actions: [
        {
          id: 'a1',
          type: 'damage',
          kind: 'skill',
          characterId: 'char.a',
          startMs: 1000,
          endMs: 1500,
          deletedStep: { formerId: 'step-0' },
          occurrence: 0,
          hits: [{ id: 'h1', hitAtMs: 1200 }],
          deletedEffectTrack: { formerId: 'track-1' },
        },
      ],
      buffs: [
        {
          id: 'b1',
          label: 'Deleted target step & event',
          source: { kind: 'manual' },
          target: { kind: 'existing', modifierId: 'm1', deletedStep: { formerId: 'step-0' } },
          trigger: {
            kind: 'event',
            on: { event: 'hit', deletedAction: { formerId: 'a-old' } },
            durationMs: 2000,
          },
          endOn: [
            { kind: 'event', on: { event: 'hit', actionId: 'a1', deletedHit: { formerId: 'h-old' } } },
          ],
        },
      ],
    };
    expect(validateTimelineStructure(tlWithDeleted)).toEqual([]);

    const imp = importBuild(exportBuild({ ...makeBaseInput(), timeline: tlWithDeleted }));
    expect(imp.ok).toBe(true);
    if (imp.ok) {
      expect(imp.value.input.timeline).toEqual(tlWithDeleted);
    }

    // Deleting an action clears any existing deletedHit
    const withDeletedHit = invalidateEventMatchHit({ event: 'hit', actionId: 'a1', hitId: 'h1' }, 'h1');
    expect(withDeletedHit).toEqual({ event: 'hit', actionId: 'a1', deletedHit: { formerId: 'h1' } });
    const afterDeleteAction = invalidateEventMatchAction(withDeletedHit, 'a1');
    expect(afterDeleteAction).toEqual({ event: 'hit', deletedAction: { formerId: 'a1' } });
    expect('deletedHit' in afterDeleteAction).toBe(false);
    expect('actionId' in afterDeleteAction).toBe(false);
    expect('hitId' in afterDeleteAction).toBe(false);

    // Illegal combination: deletedAction + deletedHit -> timeline.schema
    const badCombo = validateTimelineStructure({
      ...tlWithDeleted,
      buffs: [
        {
          ...tlWithDeleted.buffs[0]!,
          trigger: {
            kind: 'event',
            on: {
              event: 'hit',
              deletedAction: { formerId: 'a-old' },
              deletedHit: { formerId: 'h-old' },
            },
            durationMs: 2000,
          },
        },
      ],
    });
    expect(badCombo.some((i) => i.code === 'timeline.schema')).toBe(true);
  });

  it('T35: import prioritizes action exclusivity conflict over timeline errors', () => {
    const conflictedInput = {
      ...makeBaseInput(),
      rotation: {
        name: 'bad',
        steps: [
          {
            action: { id: 'act.1', skillId: 'skill.1', effectId: 'eff.1', skillLevel: 10 },
            count: 1,
            toggles: [],
          },
        ],
      },
      timeline: {
        version: 1,
        enabled: true,
        durationMs: 'not-a-number',
        actions: [],
        buffs: [],
      },
    };
    const res = importBuild(wrapBuild(conflictedInput));
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.code).toBe('schema');
      expect(res.actionError).toBe(true);
      expect(res.message).toContain('第 1 步动作无效');
    }

    // Standalone timeline native type error carries deterministic error code
    const tlOnly = importBuild(
      wrapBuild({
        ...makeBaseInput(),
        timeline: { version: 1, enabled: true, durationMs: 'bad', actions: [], buffs: [] },
      }),
    );
    expect(tlOnly.ok).toBe(false);
    if (!tlOnly.ok) {
      expect(tlOnly.code).toBe('schema');
      expect(tlOnly.actionError).toBeUndefined();
      expect(tlOnly.message).toMatch(/^timeline\.schema timeline\.durationMs:/);
    }
  });

  it('T39: stack configuration errors in structure validation', () => {
    const incGtMax = validateTimelineStructure({
      ...makeValidTimeline(),
      buffs: [
        {
          ...makeValidTimeline().buffs[0]!,
          stacking: { maxStacks: 3, increment: 4 },
        },
      ],
    });
    expect(incGtMax.some((i) => i.code === 'timeline.stack-config')).toBe(true);

    const nonStackPerStack = validateTimelineStructure({
      ...makeValidTimeline(),
      buffs: [
        {
          id: 'b2',
          label: 'Non-stacking with perStack',
          source: { kind: 'manual' },
          target: { kind: 'existing', modifierId: 'm1' },
          trigger: { kind: 'window', startMs: 0, endMs: 1000 },
          decay: { kind: 'perStack' },
        },
      ],
    });
    expect(nonStackPerStack.some((i) => i.code === 'timeline.stack-config')).toBe(true);

    const buffHitTiming = validateTimelineStructure({
      ...makeValidTimeline(),
      buffs: [
        {
          ...makeValidTimeline().buffs[0]!,
          uncertain: ['hitTiming' as unknown as 'refresh'],
        },
      ],
    });
    expect(buffHitTiming.some((i) => i.code === 'timeline.schema')).toBe(true);
  });
});
