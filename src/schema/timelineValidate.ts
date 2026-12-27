// Structural zod validation and deterministic error classification for TimelineSpec.
// Structural checks run on import, save, export and evaluation.
// Reference checks (character, step, action, hit, modifier, track) live in the engine layer.

import './jitless';
import { z } from 'zod';
import { modifierSchema, sourceRefSchema } from './validate';
import type { Modifier, SourceRef } from './types';
import {
  TIMELINE_MAX_ACTIONS,
  TIMELINE_MAX_AT_TIMES,
  TIMELINE_MAX_BUFFS,
  TIMELINE_MAX_DURATION_MS,
  TIMELINE_MAX_END_ON,
  TIMELINE_MAX_HITS_PER_ACTION,
  TIMELINE_MAX_OCCURRENCE,
  TIMELINE_MAX_STACK,
  TIMELINE_MAX_STEP_INDEX,
  TIMELINE_MAX_TOTAL_HITS,
  type TimelineEventMatch,
  type TimelineSpec,
} from './timeline';

export type TimelineErrorCode =
  | 'timeline.schema'
  | 'timeline.time-invalid'
  | 'timeline.duration-invalid'
  | 'timeline.stack-invalid'
  | 'timeline.stack-config'
  | 'timeline.duplicate-id'
  | 'timeline.ref-invalid'
  | 'timeline.ref-ambiguous'
  | 'timeline.hit-invalid'
  | 'timeline.unsupported-actor'
  | 'timeline.unresolved'
  | 'timeline.limit'
  | 'action.conflict';

export interface TimelineValidationIssue {
  level: 'error' | 'warn';
  code: TimelineErrorCode;
  path: string;
  message: string;
}

const NEW_ID_RE = /^[A-Za-z0-9][A-Za-z0-9_.:-]*$/;
const newId = z.string().min(1).max(100).regex(NEW_ID_RE, '标识格式不合法');
const refId = z.string().min(1).max(200);
const labelText = z.string().max(500);

const lazyModifier: z.ZodType<Modifier> = z.lazy(() => modifierSchema);
const lazySourceRef: z.ZodType<SourceRef> = z.lazy(() => sourceRefSchema);

function addTimelineIssue(
  ctx: z.RefinementCtx,
  code: TimelineErrorCode,
  message: string,
  path: (string | number)[] = [],
): void {
  ctx.addIssue({
    code: 'custom',
    message,
    path,
    params: { timelineCode: code },
  });
}

/** Non-negative integer milliseconds in [0, 3_600_000]. */
const timeMsSchema = z.number().superRefine((v, ctx) => {
  if (!Number.isFinite(v) || !Number.isInteger(v)) {
    addTimelineIssue(ctx, 'timeline.time-invalid', '时间必须为有限整数毫秒');
    return;
  }
  if (v < 0) {
    addTimelineIssue(ctx, 'timeline.time-invalid', '时间不能为负数');
    return;
  }
  if (v > TIMELINE_MAX_DURATION_MS) {
    addTimelineIssue(ctx, 'timeline.limit', `时间超过上限 ${TIMELINE_MAX_DURATION_MS} ms`);
  }
});

/** Positive integer milliseconds in [1, 3_600_000]. */
const durationMsSchema = z.number().superRefine((v, ctx) => {
  if (!Number.isFinite(v) || !Number.isInteger(v)) {
    addTimelineIssue(ctx, 'timeline.time-invalid', '持续时间必须为有限整数毫秒');
    return;
  }
  if (v <= 0) {
    addTimelineIssue(ctx, 'timeline.duration-invalid', '持续时间必须为正整数毫秒');
    return;
  }
  if (v > TIMELINE_MAX_DURATION_MS) {
    addTimelineIssue(ctx, 'timeline.limit', `持续时间超过上限 ${TIMELINE_MAX_DURATION_MS} ms`);
  }
});

/** Integer stack count in [1, 99]. */
const stackIntSchema = z.number().superRefine((v, ctx) => {
  if (!Number.isFinite(v) || !Number.isInteger(v) || v < 1 || v > TIMELINE_MAX_STACK) {
    addTimelineIssue(ctx, 'timeline.stack-invalid', `层数必须为 1–${TIMELINE_MAX_STACK} 的整数`);
  }
});

const deletedRefSchema = z.strictObject({
  formerId: z.string().min(1).max(200),
});

const actionKindSchema = z.enum([
  'basic',
  'heavy',
  'skill',
  'liberation',
  'intro',
  'outro',
  'echo',
  'effect',
  'custom',
]);

const damageActionKindSchema = z.enum([
  'basic',
  'heavy',
  'skill',
  'liberation',
  'intro',
  'outro',
  'echo',
  'effect',
]);

const hitSchema = z.strictObject({
  id: newId,
  hitAtMs: timeMsSchema.optional(),
  hitLabel: refId.optional(),
});

const damageActionSchema = z
  .strictObject({
    id: newId,
    type: z.literal('damage'),
    kind: damageActionKindSchema,
    characterId: refId,
    startMs: timeMsSchema,
    endMs: timeMsSchema,
    stepIndex: z.number().int().min(0).max(TIMELINE_MAX_STEP_INDEX).optional(),
    stepActionId: refId.optional(),
    deletedStep: deletedRefSchema.optional(),
    occurrence: z.number().int().min(0).max(TIMELINE_MAX_OCCURRENCE),
    hits: z.array(hitSchema).min(1).max(TIMELINE_MAX_HITS_PER_ACTION),
    effectStackTrackId: newId.optional(),
    deletedEffectTrack: deletedRefSchema.optional(),
    uncertain: z.array(z.literal('hitTiming')).max(1).optional(),
  })
  .superRefine((a, ctx) => {
    if (a.deletedStep !== undefined) {
      if (a.stepIndex !== undefined) {
        addTimelineIssue(ctx, 'timeline.schema', '存在 deletedStep 时禁止填写 stepIndex', ['stepIndex']);
      }
      if (a.stepActionId !== undefined) {
        addTimelineIssue(ctx, 'timeline.schema', '存在 deletedStep 时禁止填写 stepActionId', ['stepActionId']);
      }
    } else {
      if (a.stepIndex === undefined) {
        addTimelineIssue(ctx, 'timeline.schema', '伤害动作缺少 stepIndex', ['stepIndex']);
      }
      if (a.stepActionId === undefined) {
        addTimelineIssue(ctx, 'timeline.schema', '伤害动作缺少 stepActionId', ['stepActionId']);
      }
    }
    if (a.effectStackTrackId !== undefined && a.deletedEffectTrack !== undefined) {
      addTimelineIssue(ctx, 'timeline.schema', 'effectStackTrackId 与 deletedEffectTrack 不能同时存在', ['deletedEffectTrack']);
    }
    if (a.endMs < a.startMs) {
      addTimelineIssue(ctx, 'timeline.time-invalid', '动作结束时间不能早于开始时间', ['endMs']);
    }
    const seenHits = new Set<string>();
    let prevHitMs: number | undefined;
    for (let i = 0; i < a.hits.length; i++) {
      const h = a.hits[i]!;
      if (seenHits.has(h.id)) {
        addTimelineIssue(ctx, 'timeline.duplicate-id', `命中 id 重复：${h.id}`, ['hits', i, 'id']);
      } else {
        seenHits.add(h.id);
      }
      if (h.hitAtMs !== undefined) {
        if (h.hitAtMs < a.startMs || h.hitAtMs > a.endMs) {
          addTimelineIssue(ctx, 'timeline.time-invalid', '命中时刻必须位于动作起止时间内', ['hits', i, 'hitAtMs']);
        }
        if (prevHitMs !== undefined && h.hitAtMs < prevHitMs) {
          addTimelineIssue(ctx, 'timeline.time-invalid', '命中时刻必须按非递减顺序排列', ['hits', i, 'hitAtMs']);
        }
        prevHitMs = h.hitAtMs;
      }
    }
  });

const triggerActionSchema = z
  .strictObject({
    id: newId,
    type: z.literal('trigger'),
    kind: actionKindSchema,
    characterId: refId,
    startMs: timeMsSchema,
    endMs: timeMsSchema,
  })
  .superRefine((a, ctx) => {
    if (a.endMs < a.startMs) {
      addTimelineIssue(ctx, 'timeline.time-invalid', '触发动作结束时间不能早于开始时间', ['endMs']);
    }
  });

const switchActionSchema = z
  .strictObject({
    id: newId,
    type: z.literal('switch'),
    characterId: refId,
    startMs: timeMsSchema,
    endMs: timeMsSchema,
  })
  .superRefine((a, ctx) => {
    if (a.endMs !== a.startMs) {
      addTimelineIssue(ctx, 'timeline.time-invalid', '切人动作的 endMs 必须等于 startMs', ['endMs']);
    }
  });

const timelineActionSchema = z.discriminatedUnion('type', [
  damageActionSchema,
  triggerActionSchema,
  switchActionSchema,
]);

const timelineSourceSchema = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('character'), characterId: refId }),
  z.strictObject({ kind: z.literal('weapon'), characterId: refId, weaponId: refId }),
  z.strictObject({ kind: z.literal('echo'), characterId: refId, echoIndex: z.number().int().min(0).max(4) }),
  z.strictObject({ kind: z.literal('set'), characterId: refId, setId: refId }),
  z.strictObject({ kind: z.literal('teammate'), characterId: refId }),
  z.strictObject({ kind: z.literal('enemy') }),
  z.strictObject({ kind: z.literal('manual') }),
]);

const eventMatchSchema = z
  .strictObject({
    event: z.enum(['start', 'hit', 'end', 'switch']),
    actionId: newId.optional(),
    characterId: refId.optional(),
    actionKind: actionKindSchema.optional(),
    hitId: newId.optional(),
    deletedAction: deletedRefSchema.optional(),
    deletedHit: deletedRefSchema.optional(),
  })
  .superRefine((m, ctx) => {
    if (m.event === 'switch' && m.actionKind !== undefined) {
      addTimelineIssue(ctx, 'timeline.schema', 'switch 事件匹配禁止填写 actionKind', ['actionKind']);
    }
    if (m.deletedAction !== undefined) {
      if (m.actionId !== undefined) {
        addTimelineIssue(ctx, 'timeline.schema', '存在 deletedAction 时禁止填写 actionId', ['actionId']);
      }
      if (m.hitId !== undefined) {
        addTimelineIssue(ctx, 'timeline.schema', '存在 deletedAction 时禁止填写 hitId', ['hitId']);
      }
      if (m.deletedHit !== undefined) {
        addTimelineIssue(ctx, 'timeline.schema', '存在 deletedAction 时禁止填写 deletedHit', ['deletedHit']);
      }
    }
    if (m.deletedHit !== undefined) {
      if (m.actionId === undefined) {
        addTimelineIssue(ctx, 'timeline.schema', '存在 deletedHit 时必须填写 actionId', ['deletedHit']);
      }
      if (m.event !== 'hit') {
        addTimelineIssue(ctx, 'timeline.schema', 'deletedHit 仅允许用于 event 为 hit 的匹配', ['deletedHit']);
      }
      if (m.hitId !== undefined) {
        addTimelineIssue(ctx, 'timeline.schema', '存在 deletedHit 时禁止填写 hitId', ['hitId']);
      }
    }
    if (m.hitId !== undefined) {
      if (m.event !== 'hit') {
        addTimelineIssue(ctx, 'timeline.schema', 'hitId 仅允许用于 event 为 hit 的匹配', ['hitId']);
      }
      if (m.actionId === undefined) {
        addTimelineIssue(ctx, 'timeline.schema', '填写 hitId 时必须同时指定 actionId', ['hitId']);
      }
    }
  });

const triggerWindowSchema = z
  .strictObject({
    kind: z.literal('window'),
    startMs: timeMsSchema,
    endMs: timeMsSchema,
  })
  .superRefine((t, ctx) => {
    if (t.endMs <= t.startMs) {
      addTimelineIssue(ctx, 'timeline.time-invalid', '显式窗口的 endMs 必须大于 startMs', ['endMs']);
    }
  });

const triggerAtSchema = z
  .strictObject({
    kind: z.literal('at'),
    timesMs: z.array(timeMsSchema).min(1).max(TIMELINE_MAX_AT_TIMES),
    durationMs: durationMsSchema,
  })
  .superRefine((t, ctx) => {
    for (let i = 1; i < t.timesMs.length; i++) {
      if (t.timesMs[i]! <= t.timesMs[i - 1]!) {
        addTimelineIssue(ctx, 'timeline.time-invalid', 'timesMs 必须严格递增', ['timesMs', i]);
      }
    }
  });

const triggerEventSchema = z.strictObject({
  kind: z.literal('event'),
  on: eventMatchSchema,
  delayMs: timeMsSchema.optional(),
  durationMs: durationMsSchema,
});

const timelineTriggerSchema = z.discriminatedUnion('kind', [
  triggerWindowSchema,
  triggerAtSchema,
  triggerEventSchema,
]);

const existingTargetSchema = z
  .strictObject({
    kind: z.literal('existing'),
    modifierId: refId,
    stepIndex: z.number().int().min(0).max(TIMELINE_MAX_STEP_INDEX).optional(),
    deletedStep: deletedRefSchema.optional(),
    toggleMode: z.enum(['require', 'override']).optional(),
  })
  .superRefine((t, ctx) => {
    if (t.stepIndex !== undefined && t.deletedStep !== undefined) {
      addTimelineIssue(ctx, 'timeline.schema', 'target.stepIndex 与 target.deletedStep 不能同时存在', ['deletedStep']);
    }
  });

const manualTargetSchema = z.strictObject({
  kind: z.literal('manual'),
  modifier: lazyModifier,
  toggleMode: z.enum(['require', 'override']).optional(),
});

const trackTargetSchema = z.strictObject({
  kind: z.literal('track'),
});

const timelineBuffTargetSchema = z.discriminatedUnion('kind', [
  existingTargetSchema,
  manualTargetSchema,
  trackTargetSchema,
]);

const timelineDecaySchema = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('all') }),
  z.strictObject({ kind: z.literal('perStack') }),
  z.strictObject({
    kind: z.literal('interval'),
    intervalMs: durationMsSchema,
    amount: stackIntSchema,
  }),
]);

const timelineEndConditionSchema = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('at'), atMs: timeMsSchema }),
  z.strictObject({ kind: z.literal('event'), on: eventMatchSchema }),
]);

const consumeAmountSchema = z.union([stackIntSchema, z.literal('all')]);

const timelineConsumeSchema = z
  .strictObject({
    on: eventMatchSchema,
    amount: consumeAmountSchema,
    timing: z.enum(['afterHit', 'beforeHit']).optional(),
  })
  .superRefine((c, ctx) => {
    if (c.on.event !== 'hit') {
      addTimelineIssue(ctx, 'timeline.schema', 'consume.on.event 必须为 hit', ['on', 'event']);
    }
  });

const switchRuleSchema = z
  .strictObject({
    mode: z.enum(['keep', 'removeOnLeave', 'removeOnAnySwitch']),
    characterId: refId.optional(),
  })
  .superRefine((r, ctx) => {
    if (r.mode === 'removeOnLeave' && r.characterId === undefined) {
      addTimelineIssue(ctx, 'timeline.schema', 'switchRule.mode 为 removeOnLeave 时必须指定 characterId', ['characterId']);
    }
    if (r.mode !== 'removeOnLeave' && r.characterId !== undefined) {
      addTimelineIssue(ctx, 'timeline.schema', '仅 removeOnLeave 允许填写 characterId', ['characterId']);
    }
  });

const buffUncertainItemSchema = z.enum(['refresh', 'decay', 'switch', 'consume']);

const buffWindowSchema = z
  .strictObject({
    id: newId,
    label: labelText,
    source: timelineSourceSchema,
    target: timelineBuffTargetSchema,
    trigger: timelineTriggerSchema,
    refresh: z.enum(['refresh', 'independent', 'ignore']).optional(),
    stacking: z
      .strictObject({
        maxStacks: stackIntSchema,
        increment: stackIntSchema,
      })
      .optional(),
    decay: timelineDecaySchema.optional(),
    endOn: z.array(timelineEndConditionSchema).max(TIMELINE_MAX_END_ON).optional(),
    switchRule: switchRuleSchema.optional(),
    consume: timelineConsumeSchema.optional(),
    sources: z.array(lazySourceRef).min(1).max(20).optional(),
    uncertain: z.array(buffUncertainItemSchema).max(4).optional(),
  })
  .superRefine((b, ctx) => {
    if (b.stacking !== undefined && b.stacking.increment > b.stacking.maxStacks) {
      addTimelineIssue(ctx, 'timeline.stack-config', 'stacking.increment 不能大于 maxStacks', ['stacking', 'increment']);
    }
    if (b.target.kind === 'track' && b.stacking === undefined) {
      addTimelineIssue(ctx, 'timeline.stack-config', 'track 类型 Buff 必须配置 stacking', ['stacking']);
    }
    if (b.stacking === undefined && b.decay !== undefined && b.decay.kind !== 'all') {
      addTimelineIssue(ctx, 'timeline.stack-config', '无叠层 Buff 的 decay 只能缺省或为 all', ['decay', 'kind']);
    }
    if (b.uncertain !== undefined) {
      const seen = new Set<string>();
      for (let i = 0; i < b.uncertain.length; i++) {
        const item = b.uncertain[i]!;
        if (seen.has(item)) {
          addTimelineIssue(ctx, 'timeline.schema', `uncertain 存在重复项：${item}`, ['uncertain', i]);
        } else {
          seen.add(item);
        }
        if (item === 'decay' && b.stacking === undefined) {
          addTimelineIssue(ctx, 'timeline.schema', '无叠层 Buff 禁止在 uncertain 中标记 decay', ['uncertain', i]);
        }
        if (item === 'consume' && b.consume === undefined) {
          addTimelineIssue(ctx, 'timeline.schema', '未配置 consume 的 Buff 禁止在 uncertain 中标记 consume', ['uncertain', i]);
        }
      }
    }
  });

export const timelineSpecSchema: z.ZodType<TimelineSpec> = z
  .strictObject({
    version: z.literal(1),
    enabled: z.boolean(),
    durationMs: durationMsSchema,
    initialActiveId: refId.optional(),
    actions: z.array(timelineActionSchema).max(TIMELINE_MAX_ACTIONS),
    buffs: z.array(buffWindowSchema).max(TIMELINE_MAX_BUFFS),
  })
  .superRefine((tl, ctx) => {
    const D = tl.durationMs;
    const actionIds = new Set<string>();
    const stepOccKeys = new Set<string>();
    let totalHits = 0;

    for (let i = 0; i < tl.actions.length; i++) {
      const a = tl.actions[i]!;
      if (actionIds.has(a.id)) {
        addTimelineIssue(ctx, 'timeline.duplicate-id', `动作 id 重复：${a.id}`, ['actions', i, 'id']);
      } else {
        actionIds.add(a.id);
      }
      if (a.startMs >= D) {
        addTimelineIssue(ctx, 'timeline.time-invalid', '动作开始时间必须小于周期时长', ['actions', i, 'startMs']);
      }
      if (a.endMs > D) {
        addTimelineIssue(ctx, 'timeline.time-invalid', '动作结束时间不能超过周期时长', ['actions', i, 'endMs']);
      }
      if (a.type === 'damage') {
        totalHits += a.hits.length;
        if (a.deletedStep === undefined && a.stepIndex !== undefined) {
          const key = `${a.stepIndex}:${a.occurrence}`;
          if (stepOccKeys.has(key)) {
            addTimelineIssue(
              ctx,
              'timeline.duplicate-id',
              `同一轮换步骤第 ${a.stepIndex + 1} 步的第 ${a.occurrence + 1} 次使用被重复引用`,
              ['actions', i, 'occurrence'],
            );
          } else {
            stepOccKeys.add(key);
          }
        }
        for (let hIdx = 0; hIdx < a.hits.length; hIdx++) {
          const h = a.hits[hIdx]!;
          if (h.hitAtMs !== undefined && h.hitAtMs >= D) {
            addTimelineIssue(
              ctx,
              'timeline.time-invalid',
              '命中时刻必须小于周期时长',
              ['actions', i, 'hits', hIdx, 'hitAtMs'],
            );
          }
        }
      }
    }

    if (totalHits > TIMELINE_MAX_TOTAL_HITS) {
      addTimelineIssue(
        ctx,
        'timeline.limit',
        `总命中数 ${totalHits} 超过上限 ${TIMELINE_MAX_TOTAL_HITS}`,
        ['actions'],
      );
    }

    const buffIds = new Set<string>();
    for (let i = 0; i < tl.buffs.length; i++) {
      const b = tl.buffs[i]!;
      if (buffIds.has(b.id)) {
        addTimelineIssue(ctx, 'timeline.duplicate-id', `Buff id 重复：${b.id}`, ['buffs', i, 'id']);
      } else {
        buffIds.add(b.id);
      }
      if (b.trigger.kind === 'window') {
        if (b.trigger.startMs >= D) {
          addTimelineIssue(ctx, 'timeline.time-invalid', '显式窗口开始时间必须小于周期时长', ['buffs', i, 'trigger', 'startMs']);
        }
        if (b.trigger.endMs > D) {
          addTimelineIssue(ctx, 'timeline.time-invalid', '显式窗口结束时间不能超过周期时长', ['buffs', i, 'trigger', 'endMs']);
        }
      } else if (b.trigger.kind === 'at') {
        for (let tIdx = 0; tIdx < b.trigger.timesMs.length; tIdx++) {
          if (b.trigger.timesMs[tIdx]! >= D) {
            addTimelineIssue(
              ctx,
              'timeline.time-invalid',
              '触发时刻必须小于周期时长',
              ['buffs', i, 'trigger', 'timesMs', tIdx],
            );
          }
        }
      }
      if (b.endOn !== undefined) {
        for (let eIdx = 0; eIdx < b.endOn.length; eIdx++) {
          const cond = b.endOn[eIdx]!;
          if (cond.kind === 'at' && cond.atMs > D) {
            addTimelineIssue(
              ctx,
              'timeline.time-invalid',
              '定时终止时刻不能超过周期时长',
              ['buffs', i, 'endOn', eIdx, 'atMs'],
            );
          }
        }
      }
    }
  });

/** Format a path array as `timeline.buffs[2].trigger.durationMs`. */
export function formatTimelinePath(path: readonly PropertyKey[]): string {
  const segs = path.length > 0 && path[0] === 'timeline' ? path : ['timeline', ...path];
  let out = '';
  for (let i = 0; i < segs.length; i++) {
    const s = segs[i]!;
    if (typeof s === 'number') {
      out += `[${s}]`;
    } else {
      const text = String(s);
      out += i === 0 ? text : `.${text}`;
    }
  }
  return out;
}

function getAtPath(root: unknown, path: readonly PropertyKey[]): unknown {
  let cur: unknown = root;
  for (const seg of path) {
    if (cur === null || typeof cur !== 'object') return undefined;
    cur = (cur as Record<PropertyKey, unknown>)[seg];
  }
  return cur;
}

const DURATION_KEYS = new Set(['durationMs', 'intervalMs']);
const TIME_KEYS = new Set(['startMs', 'endMs', 'hitAtMs', 'delayMs', 'atMs']);
const STACK_KEYS = new Set(['maxStacks', 'increment', 'amount']);

/**
 * Map a zod issue inside `timeline` to the deterministic error code defined in §4.4.
 * Works for both custom refinements (carrying `params.timelineCode`) and native zod issues.
 */
export function classifyTimelineIssue(issue: z.core.$ZodIssue, rawTimeline: unknown): TimelineErrorCode {
  if (issue.code === 'custom') {
    const params = (issue as { params?: Record<string, unknown> }).params;
    if (typeof params?.timelineCode === 'string') {
      return params.timelineCode as TimelineErrorCode;
    }
  }

  // Strip leading 'timeline' if present to inspect relative path in rawTimeline.
  const relPath = issue.path.length > 0 && issue.path[0] === 'timeline' ? issue.path.slice(1) : issue.path;
  const lastKey = relPath.length > 0 ? relPath[relPath.length - 1] : undefined;
  const parentKey = relPath.length > 1 ? relPath[relPath.length - 2] : undefined;
  const rawVal = getAtPath(rawTimeline, relPath);

  if (issue.code === 'too_big') {
    const origin = (issue as { origin?: string }).origin;
    if (origin === 'array') return 'timeline.limit';
    if (origin === 'number') {
      if (typeof lastKey === 'string' && (DURATION_KEYS.has(lastKey) || TIME_KEYS.has(lastKey))) {
        return 'timeline.limit';
      }
      if (parentKey === 'timesMs') return 'timeline.limit';
      if (typeof lastKey === 'string' && STACK_KEYS.has(lastKey)) return 'timeline.stack-invalid';
    }
  }

  if (issue.code === 'invalid_union' && lastKey === 'amount') {
    if (typeof rawVal === 'number') return 'timeline.stack-invalid';
    return 'timeline.schema';
  }

  if (typeof rawVal === 'number') {
    const isTimeOrDur =
      (typeof lastKey === 'string' && (DURATION_KEYS.has(lastKey) || TIME_KEYS.has(lastKey))) ||
      parentKey === 'timesMs';
    if (isTimeOrDur) {
      if (!Number.isFinite(rawVal) || !Number.isInteger(rawVal)) return 'timeline.time-invalid';
      if (typeof lastKey === 'string' && DURATION_KEYS.has(lastKey)) {
        if (rawVal <= 0) return 'timeline.duration-invalid';
        if (rawVal > TIMELINE_MAX_DURATION_MS) return 'timeline.limit';
      } else {
        if (rawVal < 0) return 'timeline.time-invalid';
        if (rawVal > TIMELINE_MAX_DURATION_MS) return 'timeline.limit';
      }
      return 'timeline.time-invalid';
    }
    if (typeof lastKey === 'string' && STACK_KEYS.has(lastKey)) {
      return 'timeline.stack-invalid';
    }
  }

  return 'timeline.schema';
}

/**
 * Run structural validation on a raw `timeline` value and return deterministically sorted issues
 * (sorted by field path lexicographically, then by error code).
 */
export function validateTimelineStructure(rawTimeline: unknown): TimelineValidationIssue[] {
  if (rawTimeline === null || typeof rawTimeline !== 'object' || Array.isArray(rawTimeline)) {
    return [
      {
        level: 'error',
        code: 'timeline.schema',
        path: 'timeline',
        message: 'timeline: 必须为对象',
      },
    ];
  }

  const parsed = timelineSpecSchema.safeParse(rawTimeline);
  if (parsed.success) return [];

  const out: TimelineValidationIssue[] = [];
  const seen = new Set<string>();
  for (const issue of parsed.error.issues) {
    const code = classifyTimelineIssue(issue, rawTimeline);
    const path = formatTimelinePath(issue.path);
    const message = `${path}: ${issue.message}`;
    const key = `${path}\0${code}\0${message}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ level: 'error', code, path, message });
  }

  out.sort((a, b) => a.path.localeCompare(b.path) || a.code.localeCompare(b.code) || a.message.localeCompare(b.message));
  return out;
}

/** Pure helper: mark a TimelineEventMatch as deletedAction, clearing actionId, hitId and deletedHit. */
export function invalidateEventMatchAction(match: TimelineEventMatch, formerId: string): TimelineEventMatch {
  const next: TimelineEventMatch = { event: match.event, deletedAction: { formerId } };
  if (match.characterId !== undefined) next.characterId = match.characterId;
  if (match.actionKind !== undefined) next.actionKind = match.actionKind;
  return next;
}

/** Pure helper: mark a TimelineEventMatch as deletedHit, clearing hitId while keeping actionId. */
export function invalidateEventMatchHit(match: TimelineEventMatch, formerId: string): TimelineEventMatch {
  const next: TimelineEventMatch = { event: match.event, deletedHit: { formerId } };
  if (match.actionId !== undefined) next.actionId = match.actionId;
  if (match.characterId !== undefined) next.characterId = match.characterId;
  if (match.actionKind !== undefined) next.actionKind = match.actionKind;
  return next;
}
