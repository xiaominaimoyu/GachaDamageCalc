// Discrete-event timeline compiler and evaluator (game-agnostic).
// Integer milliseconds, half-open [start, end) intervals, deterministic 8-phase
// same-millisecond ordering, and strict event/memory limits.

import {
  TIMELINE_MAX_ACTIVE_ENTRIES,
  TIMELINE_MAX_EVENTS,
  TIMELINE_MAX_ISSUES,
  TIMELINE_MAX_PRESENCE,
  TIMELINE_MAX_RESULT_BYTES,
  TIMELINE_MAX_SEGMENTS,
  TIMELINE_MAX_STATES,
  TIMELINE_MAX_TRACE,
  TIMELINE_MAX_UNVERIFIED_DETAILS,
  TIMELINE_MAX_WARNINGS,
  type Ms,
  type TimelineAction,
  type TimelineActionKind,
  type TimelineBuffWindow,
  type TimelineDamageAction,
  type TimelineDecay,
  type TimelineEventMatch,
  type TimelineSpec,
} from '../schema/timeline';
import { validateTimelineStructure } from '../schema/timelineValidate';
import type { CalcInput, GameData, Id, Modifier, PolicyValue } from '../schema/types';
import {
  POLICY_TIMELINE_CONSUME,
  POLICY_TIMELINE_DECAY,
  POLICY_TIMELINE_HIT_TIMING,
  POLICY_TIMELINE_REFRESH,
  POLICY_TIMELINE_SWITCH,
  resolveTimelinePolicy,
  type TimelinePolicyDef,
} from './timelinePolicies';
import {
  checkRotationActionExclusivity,
  classifyDynamicEffectSteps,
  evaluateProjectedHit,
  validateTimelineReferences,
  withoutTimeline,
  type HitBlockedBuff,
} from './timelineProject';
import type { DamageTriple, EvaluateOptions, GamePlugin, Issue, StepResult } from './types';

export interface ActiveBuffState {
  buffId: Id;
  modifierId?: Id;
  stacks: number;
  nextExpiryMs: Ms;
}

export interface TimelineState {
  tMs: Ms;
  activeCharacterId?: Id;
  active: ActiveBuffState[];
}

export interface TimelineTraceEvent {
  tMs: Ms;
  phase: number;
  buffId?: Id;
  actionId?: Id;
  hitId?: Id;
  change: 'apply' | 'refresh' | 'ignore' | 'expire' | 'decay' | 'end' | 'consume' | 'switch';
  stacksAfter?: number;
}

export type TimelineSegmentEndReason =
  | 'expire'
  | 'decay'
  | 'end'
  | 'consume'
  | 'switch'
  | 'cycleEnd'
  | 'change';

export interface TimelineBuffSegment {
  buffId: Id;
  startMs: Ms;
  endMs: Ms;
  stacks: number;
  endReason: TimelineSegmentEndReason;
}

export interface TimelinePresenceSegment {
  characterId: Id;
  startMs: Ms;
  endMs: Ms;
}

export interface TimelineUnverifiedDetail {
  buffId?: Id;
  actionId?: Id;
  value: string;
  source: 'explicit' | 'policy';
}

export interface TimelineUnverifiedUse {
  ref: string;
  key: string;
  value: string;
  buffIds: Id[];
  actionIds: Id[];
  message: string;
  details?: TimelineUnverifiedDetail[];
}

export interface CompiledTimeline {
  readonly issues: Issue[];
  readonly trace: TimelineTraceEvent[];
  readonly states: TimelineState[];
  readonly hitStates: ReadonlyMap<string, TimelineState>;
}

export interface TimelineHitResult {
  actionId: Id;
  hitId: Id;
  stepIndex: number;
  occurrence: number;
  hitAtMs: Ms;
  hitLabel?: string;
  damage: DamageTriple;
  step: StepResult;
  activeBuffs: ActiveBuffState[];
  appliedBuffIds: Id[];
  blockedBuffs: HitBlockedBuff[];
  projectedModifiers: Modifier[];
}

export interface TimelineActionResult {
  actionId: Id;
  type: TimelineAction['type'];
  startMs: Ms;
  endMs: Ms;
  damage: DamageTriple;
  hits: TimelineHitResult[];
}

export interface TimelineResult {
  ok: boolean;
  durationMs: Ms;
  total: DamageTriple | null;
  dps: DamageTriple | null;
  actions: TimelineActionResult[];
  segments: TimelineBuffSegment[];
  presence: TimelinePresenceSegment[];
  trace: TimelineTraceEvent[];
  unverified: TimelineUnverifiedUse[];
  warnings: string[];
  issues: Issue[];
}

class TimelineLimitError extends Error {
  readonly code = 'timeline.limit';
  constructor(message: string) {
    super(message);
    this.name = 'TimelineLimitError';
  }
}

class TimelineCompileError extends Error {
  readonly code: string;
  constructor(code: string, message: string) {
    super(message);
    this.name = 'TimelineCompileError';
    this.code = code;
  }
}

interface BuffInstance {
  stacks: number;
  expiresAtMs: Ms;
  nextDecayAtMs?: Ms;
}

interface ResolvedBuffConfig {
  buff: TimelineBuffWindow;
  buffIndex: number;
  refresh: 'refresh' | 'independent' | 'ignore';
  decay: TimelineDecay;
  switchMode: 'keep' | 'removeOnLeave' | 'removeOnAnySwitch';
  switchCharId?: Id;
  consumeTiming?: 'afterHit' | 'beforeHit';
  modifierId?: Id;
}

interface ResolvedHitInfo {
  action: TimelineDamageAction;
  actionIndex: number;
  hitIndex: number;
  hitId: Id;
  hitAtMs: Ms;
  hitLabel?: string;
}

interface InternalCompileResult {
  ok: boolean;
  issues: Issue[];
  trace: TimelineTraceEvent[];
  states: TimelineState[];
  hitStates: Map<string, TimelineState>;
  segments: TimelineBuffSegment[];
  presence: TimelinePresenceSegment[];
  unverified: TimelineUnverifiedUse[];
  resolvedHits: ResolvedHitInfo[];
}

interface UnverifiedBucket {
  def: TimelinePolicyDef;
  buffIds: Id[];
  actionIds: Id[];
  buffIdSet: Set<Id>;
  actionIdSet: Set<Id>;
  details: TimelineUnverifiedDetail[];
}

function emptyFailure(durationMs: Ms, issues: Issue[]): TimelineResult {
  const deduped = dedupeIssues(issues);
  const warnings = deduped.filter((i) => i.level === 'warn').map((i) => `${i.code}: ${i.message}`);
  return {
    ok: false,
    durationMs,
    total: null,
    dps: null,
    actions: [],
    segments: [],
    presence: [],
    trace: [],
    unverified: [],
    warnings,
    issues: deduped,
  };
}

function dedupeIssues(issues: readonly Issue[]): Issue[] {
  const out: Issue[] = [];
  const seen = new Set<string>();
  for (const iss of issues) {
    const key = `${iss.level}\0${iss.code}\0${iss.message}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(iss);
  }
  return out;
}

function eventMatchHit(
  m: TimelineEventMatch,
  event: 'start' | 'hit' | 'end' | 'switch',
  ctx: {
    actionId?: Id;
    characterId?: Id;
    actionKind?: TimelineActionKind;
    hitId?: Id;
  },
): boolean {
  if (m.deletedAction !== undefined || m.deletedHit !== undefined) return false;
  if (m.event !== event) return false;
  if (m.actionId !== undefined && m.actionId !== ctx.actionId) return false;
  if (m.characterId !== undefined && m.characterId !== ctx.characterId) return false;
  if (m.actionKind !== undefined && m.actionKind !== ctx.actionKind) return false;
  if (m.hitId !== undefined && m.hitId !== ctx.hitId) return false;
  return true;
}

function statesEqual(a: TimelineState, b: TimelineState): boolean {
  if (a.activeCharacterId !== b.activeCharacterId) return false;
  if (a.active.length !== b.active.length) return false;
  for (let i = 0; i < a.active.length; i++) {
    const x = a.active[i]!;
    const y = b.active[i]!;
    if (
      x.buffId !== y.buffId ||
      x.stacks !== y.stacks ||
      x.nextExpiryMs !== y.nextExpiryMs ||
      x.modifierId !== y.modifierId
    ) {
      return false;
    }
  }
  return true;
}

function buildUnverifiedList(buckets: Map<string, UnverifiedBucket>): TimelineUnverifiedUse[] {
  const order = ['F52', 'F53', 'F54', 'F55', 'F56'];
  const out: TimelineUnverifiedUse[] = [];
  let totalDetails = 0;

  for (const ref of order) {
    const bucket = buckets.get(ref);
    if (!bucket || bucket.details.length === 0) continue;
    totalDetails += bucket.details.length;
    if (totalDetails > TIMELINE_MAX_UNVERIFIED_DETAILS) {
      throw new TimelineLimitError(
        `timeline: 未核实明细条数超过上限 ${TIMELINE_MAX_UNVERIFIED_DETAILS}`,
      );
    }
    const distinctValues = new Set(bucket.details.map((d) => d.value));
    const value = distinctValues.size === 1 ? bucket.details[0]!.value : 'mixed';
    const item: TimelineUnverifiedUse = {
      ref: bucket.def.ref,
      key: bucket.def.key,
      value,
      buffIds: bucket.buffIds,
      actionIds: bucket.actionIds,
      message: bucket.def.message,
    };
    if (distinctValues.size > 1 || bucket.details.length > 0) {
      item.details = bucket.details;
    }
    out.push(item);
  }
  return out;
}

function compileTimelineInternal(
  timeline: TimelineSpec,
  policies?: Record<string, PolicyValue>,
  initialCharacterId?: Id,
): InternalCompileResult {
  const structIssues = validateTimelineStructure(timeline);
  if (structIssues.length > 0) {
    return {
      ok: false,
      issues: structIssues.map((s) => ({ level: 'error', code: s.code, message: s.message })),
      trace: [],
      states: [],
      hitStates: new Map(),
      segments: [],
      presence: [],
      unverified: [],
      resolvedHits: [],
    };
  }

  const D = timeline.durationMs;
  const issues: Issue[] = [];
  const policyInvalidWarned = new Set<string>();
  const buckets = new Map<string, UnverifiedBucket>();

  const recordUnverified = (
    def: TimelinePolicyDef,
    detail: TimelineUnverifiedDetail,
  ): void => {
    let bucket = buckets.get(def.ref);
    if (!bucket) {
      bucket = {
        def,
        buffIds: [],
        actionIds: [],
        buffIdSet: new Set(),
        actionIdSet: new Set(),
        details: [],
      };
      buckets.set(def.ref, bucket);
    }
    if (detail.buffId !== undefined && !bucket.buffIdSet.has(detail.buffId)) {
      bucket.buffIdSet.add(detail.buffId);
      bucket.buffIds.push(detail.buffId);
    }
    if (detail.actionId !== undefined && !bucket.actionIdSet.has(detail.actionId)) {
      bucket.actionIdSet.add(detail.actionId);
      bucket.actionIds.push(detail.actionId);
    }
    bucket.details.push(detail);
  };

  const warnInvalidPolicy = (def: TimelinePolicyDef, rawVal: PolicyValue | undefined): void => {
    if (policyInvalidWarned.has(def.key)) return;
    policyInvalidWarned.add(def.key);
    issues.push({
      level: 'warn',
      code: 'timeline.policy-invalid',
      message: `策略 ${def.key} 的值 ${String(rawVal)} 无效，已回退到默认值 ${def.default}`,
    });
  };

  // 1. Resolve hit timings (F52) and check ordering.
  const resolvedHits: ResolvedHitInfo[] = [];
  for (let aIdx = 0; aIdx < timeline.actions.length; aIdx++) {
    const a = timeline.actions[aIdx]!;
    if (a.type !== 'damage') continue;
    const isHitUncertain = a.uncertain?.includes('hitTiming') ?? false;
    let prevHitMs: number | undefined;

    for (let hIdx = 0; hIdx < a.hits.length; hIdx++) {
      const h = a.hits[hIdx]!;
      let resolvedMs: number | undefined;
      if (h.hitAtMs !== undefined) {
        resolvedMs = h.hitAtMs;
        if (isHitUncertain) {
          recordUnverified(POLICY_TIMELINE_HIT_TIMING, {
            actionId: a.id,
            value: String(h.hitAtMs),
            source: 'explicit',
          });
        }
      } else {
        const res = resolveTimelinePolicy(POLICY_TIMELINE_HIT_TIMING, undefined, isHitUncertain, policies);
        if (res.policyInvalid) warnInvalidPolicy(POLICY_TIMELINE_HIT_TIMING, res.rawInvalidValue);
        if (res.reportUnverified) {
          recordUnverified(POLICY_TIMELINE_HIT_TIMING, {
            actionId: a.id,
            value: res.reportedValue,
            source: 'policy',
          });
        }
        if (res.unresolved) {
          issues.push({
            level: 'error',
            code: 'timeline.unresolved',
            message: `timeline.actions[${aIdx}].hits[${hIdx}].hitAtMs: 缺少命中时刻且 timelineHitTiming 为 error`,
          });
          continue;
        }
        resolvedMs = a.startMs;
      }

      if (resolvedMs < a.startMs || resolvedMs > a.endMs || resolvedMs >= D) {
        issues.push({
          level: 'error',
          code: 'timeline.time-invalid',
          message: `timeline.actions[${aIdx}].hits[${hIdx}].hitAtMs: 命中时刻 ${resolvedMs} 超出动作区间或周期范围`,
        });
        continue;
      }
      if (prevHitMs !== undefined && resolvedMs < prevHitMs) {
        issues.push({
          level: 'error',
          code: 'timeline.time-invalid',
          message: `timeline.actions[${aIdx}].hits[${hIdx}].hitAtMs: 命中时刻必须按非递减顺序排列`,
        });
        continue;
      }
      prevHitMs = resolvedMs;
      resolvedHits.push({
        action: a,
        actionIndex: aIdx,
        hitIndex: hIdx,
        hitId: h.id,
        hitAtMs: resolvedMs,
        hitLabel: h.hitLabel,
      });
    }
  }

  // 2. Resolve buff policies (F53-F56) and stacking/refresh/decay combinations.
  const buffConfigs: ResolvedBuffConfig[] = [];
  for (let bIdx = 0; bIdx < timeline.buffs.length; bIdx++) {
    const b = timeline.buffs[bIdx]!;
    const unc = new Set(b.uncertain ?? []);

    // F53: refresh
    const refreshRes = resolveTimelinePolicy(POLICY_TIMELINE_REFRESH, b.refresh, unc.has('refresh'), policies);
    if (refreshRes.policyInvalid) warnInvalidPolicy(POLICY_TIMELINE_REFRESH, refreshRes.rawInvalidValue);
    if (refreshRes.reportUnverified) {
      recordUnverified(POLICY_TIMELINE_REFRESH, {
        buffId: b.id,
        value: refreshRes.reportedValue,
        source: refreshRes.source,
      });
    }
    if (refreshRes.unresolved) {
      issues.push({
        level: 'error',
        code: 'timeline.unresolved',
        message: `timeline.buffs[${bIdx}].refresh: 缺少刷新策略且 timelineRefresh 为 error`,
      });
    }

    // F54: decay (only for stacking buffs)
    let resolvedDecay: TimelineDecay | undefined;
    if (b.stacking !== undefined) {
      const explicitDecayKind = b.decay?.kind;
      const decayRes = resolveTimelinePolicy(POLICY_TIMELINE_DECAY, explicitDecayKind, unc.has('decay'), policies);
      if (decayRes.policyInvalid) warnInvalidPolicy(POLICY_TIMELINE_DECAY, decayRes.rawInvalidValue);
      if (decayRes.reportUnverified) {
        recordUnverified(POLICY_TIMELINE_DECAY, {
          buffId: b.id,
          value: decayRes.reportedValue,
          source: decayRes.source,
        });
      }
      if (decayRes.unresolved) {
        issues.push({
          level: 'error',
          code: 'timeline.unresolved',
          message: `timeline.buffs[${bIdx}].decay: 叠层 Buff 缺少衰减策略且 timelineDecay 为 error`,
        });
      } else if (b.decay !== undefined) {
        resolvedDecay = b.decay;
      } else if (decayRes.value === 'all') {
        resolvedDecay = { kind: 'all' };
      } else if (decayRes.value === 'perStack') {
        resolvedDecay = { kind: 'perStack' };
      }
    } else {
      resolvedDecay = { kind: 'all' };
    }

    // Check refresh/decay combination once both are resolved (§2.5)
    if (b.stacking !== undefined && refreshRes.value !== undefined && resolvedDecay !== undefined) {
      if (resolvedDecay.kind === 'perStack' && refreshRes.value !== 'independent') {
        issues.push({
          level: 'error',
          code: 'timeline.stack-config',
          message: `timeline.buffs[${bIdx}].decay: perStack 衰减仅允许与 independent 刷新策略组合`,
        });
      }
      if (
        resolvedDecay.kind === 'interval' &&
        refreshRes.value !== 'refresh' &&
        refreshRes.value !== 'ignore'
      ) {
        issues.push({
          level: 'error',
          code: 'timeline.stack-config',
          message: `timeline.buffs[${bIdx}].decay: interval 衰减仅允许与 refresh 或 ignore 刷新策略组合`,
        });
      }
    }

    // F55: switchRule
    const switchRes = resolveTimelinePolicy(
      POLICY_TIMELINE_SWITCH,
      b.switchRule?.mode,
      unc.has('switch'),
      policies,
    );
    if (switchRes.policyInvalid) warnInvalidPolicy(POLICY_TIMELINE_SWITCH, switchRes.rawInvalidValue);
    if (switchRes.reportUnverified) {
      recordUnverified(POLICY_TIMELINE_SWITCH, {
        buffId: b.id,
        value: switchRes.reportedValue,
        source: switchRes.source,
      });
    }

    // F56: consume timing
    let consumeTiming: 'afterHit' | 'beforeHit' | undefined;
    if (b.consume !== undefined) {
      const consumeRes = resolveTimelinePolicy(
        POLICY_TIMELINE_CONSUME,
        b.consume.timing,
        unc.has('consume'),
        policies,
      );
      if (consumeRes.policyInvalid) warnInvalidPolicy(POLICY_TIMELINE_CONSUME, consumeRes.rawInvalidValue);
      if (consumeRes.reportUnverified) {
        recordUnverified(POLICY_TIMELINE_CONSUME, {
          buffId: b.id,
          value: consumeRes.reportedValue,
          source: consumeRes.source,
        });
      }
      consumeTiming = consumeRes.value as 'afterHit' | 'beforeHit';
    }

    const modifierId =
      b.target.kind === 'existing'
        ? b.target.modifierId
        : b.target.kind === 'manual'
          ? b.target.modifier.id
          : undefined;

    if (refreshRes.value !== undefined && resolvedDecay !== undefined) {
      buffConfigs.push({
        buff: b,
        buffIndex: bIdx,
        refresh: refreshRes.value as 'refresh' | 'independent' | 'ignore',
        decay: resolvedDecay,
        switchMode: (switchRes.value ?? 'keep') as 'keep' | 'removeOnLeave' | 'removeOnAnySwitch',
        switchCharId: b.switchRule?.characterId,
        consumeTiming,
        modifierId,
      });
    }
  }

  if (issues.some((i) => i.level === 'error')) {
    return {
      ok: false,
      issues: dedupeIssues(issues),
      trace: [],
      states: [],
      hitStates: new Map(),
      segments: [],
      presence: [],
      unverified: [],
      resolvedHits: [],
    };
  }

  // 3. Discrete-event simulation with exact 50,000 event cap & snapshot caps.
  try {
    let eventCount = 0;
    const countEvent = (): void => {
      eventCount++;
      if (eventCount > TIMELINE_MAX_EVENTS) {
        throw new TimelineLimitError(`timeline: 模拟事件超过 ${TIMELINE_MAX_EVENTS}`);
      }
    };

    const trace: TimelineTraceEvent[] = [];
    const pushTrace = (ev: TimelineTraceEvent): void => {
      if (trace.length >= TIMELINE_MAX_TRACE) {
        throw new TimelineLimitError(`timeline: 轨迹事件超过上限 ${TIMELINE_MAX_TRACE}`);
      }
      trace.push(ev);
    };

    const segments: TimelineBuffSegment[] = [];
    const pushSegment = (seg: TimelineBuffSegment): void => {
      if (segments.length >= TIMELINE_MAX_SEGMENTS) {
        throw new TimelineLimitError(`timeline: Buff 分段数超过上限 ${TIMELINE_MAX_SEGMENTS}`);
      }
      segments.push(seg);
    };

    const presence: TimelinePresenceSegment[] = [];
    const pushPresence = (seg: TimelinePresenceSegment): void => {
      if (presence.length >= TIMELINE_MAX_PRESENCE) {
        throw new TimelineLimitError(`timeline: 在场分段数超过上限 ${TIMELINE_MAX_PRESENCE}`);
      }
      presence.push(seg);
    };

    const beyondEndWarned = new Set<Id>();
    const warnBeyondEnd = (buffId: Id): void => {
      if (beyondEndWarned.has(buffId)) return;
      beyondEndWarned.add(buffId);
      issues.push({
        level: 'warn',
        code: 'timeline.event-beyond-end',
        message: `Buff ${buffId} 的触发到达或超过周期末尾，已丢弃`,
      });
    };

    const stackCappedWarned = new Set<Id>();
    const warnStackCapped = (buffId: Id, maxStacks: number): void => {
      if (stackCappedWarned.has(buffId)) return;
      stackCappedWarned.add(buffId);
      issues.push({
        level: 'warn',
        code: 'timeline.stack-capped',
        message: `Buff ${buffId} 叠层超过上限 ${maxStacks}，已封顶`,
      });
    };

    const offFieldWarned = new Set<Id>();
    const warnOffField = (actionId: Id, charId: Id): void => {
      if (offFieldWarned.has(actionId)) return;
      offFieldWarned.add(actionId);
      issues.push({
        level: 'warn',
        code: 'timeline.off-field',
        message: `伤害动作 ${actionId} 开始时角色 ${charId} 不在场，仍照常计算`,
      });
    };

    // Runtime state per buff
    interface BuffRuntime {
      cfg: ResolvedBuffConfig;
      instances: BuffInstance[];
      openSegment: { startMs: Ms; stacks: number } | null;
    }
    const runtimes: BuffRuntime[] = buffConfigs.map((cfg) => ({
      cfg,
      instances: [],
      openSegment: null,
    }));

    const totalStacks = (rt: BuffRuntime): number => {
      let s = 0;
      for (const inst of rt.instances) s += inst.stacks;
      return s;
    };

    const syncSegment = (rt: BuffRuntime, t: Ms, reason: TimelineSegmentEndReason): void => {
      const curStacks = totalStacks(rt);
      if (rt.openSegment !== null) {
        if (rt.openSegment.stacks === curStacks) return;
        if (t > rt.openSegment.startMs) {
          pushSegment({
            buffId: rt.cfg.buff.id,
            startMs: rt.openSegment.startMs,
            endMs: t,
            stacks: rt.openSegment.stacks,
            endReason: curStacks === 0 ? reason : 'change',
          });
        }
        rt.openSegment = curStacks > 0 ? { startMs: t, stacks: curStacks } : null;
      } else if (curStacks > 0) {
        rt.openSegment = { startMs: t, stacks: curStacks };
      }
    };

    const applyBuffTrigger = (
      rt: BuffRuntime,
      t: Ms,
      durationMs: Ms,
      phase: number,
      actionId?: Id,
      hitId?: Id,
    ): void => {
      if (t >= D) {
        warnBeyondEnd(rt.cfg.buff.id);
        return;
      }
      const { buff, refresh, decay } = rt.cfg;
      const isStacking = buff.stacking !== undefined;
      const maxStacks = buff.stacking?.maxStacks ?? 1;
      const inc = buff.stacking?.increment ?? 1;
      const expiresAtMs = t + durationMs;
      const activeBefore = rt.instances.length > 0;

      if (!activeBefore) {
        if (isStacking && decay.kind === 'perStack') {
          for (let k = 0; k < inc; k++) {
            rt.instances.push({ stacks: 1, expiresAtMs });
          }
        } else {
          const nextDecayAtMs =
            isStacking && decay.kind === 'interval' ? t + decay.intervalMs : undefined;
          rt.instances.push({
            stacks: inc,
            expiresAtMs,
            ...(nextDecayAtMs !== undefined && nextDecayAtMs < expiresAtMs ? { nextDecayAtMs } : {}),
          });
        }
        syncSegment(rt, t, 'change');
        pushTrace({ tMs: t, phase, buffId: buff.id, actionId, hitId, change: 'apply', stacksAfter: totalStacks(rt) });
        return;
      }

      if (refresh === 'ignore') {
        pushTrace({ tMs: t, phase, buffId: buff.id, actionId, hitId, change: 'ignore', stacksAfter: totalStacks(rt) });
        return;
      }

      if (refresh === 'refresh') {
        const cur = totalStacks(rt);
        let nextStacks = isStacking ? cur + inc : 1;
        if (isStacking && nextStacks > maxStacks) {
          nextStacks = maxStacks;
          warnStackCapped(buff.id, maxStacks);
        }
        const nextDecayAtMs =
          isStacking && decay.kind === 'interval' ? t + decay.intervalMs : undefined;
        rt.instances = [
          {
            stacks: nextStacks,
            expiresAtMs,
            ...(nextDecayAtMs !== undefined && nextDecayAtMs < expiresAtMs ? { nextDecayAtMs } : {}),
          },
        ];
        syncSegment(rt, t, 'change');
        pushTrace({ tMs: t, phase, buffId: buff.id, actionId, hitId, change: 'refresh', stacksAfter: totalStacks(rt) });
        return;
      }

      // refresh === 'independent'
      if (!isStacking) {
        // Non-stacking independent: track instance expiry, stacks remain 1 while any instance is alive.
        rt.instances.push({ stacks: 0, expiresAtMs });
        // Ensure total stacks stay 1 by keeping first active instance at 1 and updating on expiry.
        // Simpler: store stacks=1 on each instance? No, totalStacks must be 1 for non-stacking!
        // Fix: normalize non-stacking instances so totalStacks is always 1 when instances.length > 0.
        rt.instances[0]!.stacks = 1;
        for (let k = 1; k < rt.instances.length; k++) rt.instances[k]!.stacks = 0;
        syncSegment(rt, t, 'change');
        pushTrace({ tMs: t, phase, buffId: buff.id, actionId, hitId, change: 'apply', stacksAfter: 1 });
        return;
      }

      const cur = totalStacks(rt);
      const room = Math.max(0, maxStacks - cur);
      if (inc > room) {
        warnStackCapped(buff.id, maxStacks);
      }
      const added = Math.min(inc, room);
      if (added > 0) {
        if (decay.kind === 'perStack') {
          for (let k = 0; k < added; k++) {
            rt.instances.push({ stacks: 1, expiresAtMs });
          }
        } else {
          rt.instances.push({ stacks: added, expiresAtMs });
        }
      }
      syncSegment(rt, t, 'change');
      pushTrace({ tMs: t, phase, buffId: buff.id, actionId, hitId, change: 'apply', stacksAfter: totalStacks(rt) });
    };

    const normalizeNonStacking = (rt: BuffRuntime): void => {
      if (rt.cfg.buff.stacking === undefined && rt.instances.length > 0) {
        rt.instances[0]!.stacks = 1;
        for (let k = 1; k < rt.instances.length; k++) rt.instances[k]!.stacks = 0;
      }
    };

    const consumeStacksFifo = (rt: BuffRuntime, amount: number | 'all'): boolean => {
      if (rt.instances.length === 0) return false;
      if (rt.cfg.buff.stacking === undefined || amount === 'all') {
        rt.instances = [];
        return true;
      }
      let rem = amount;
      while (rem > 0 && rt.instances.length > 0) {
        const first = rt.instances[0]!;
        if (first.stacks <= rem) {
          rem -= first.stacks;
          rt.instances.shift();
        } else {
          first.stacks -= rem;
          rem = 0;
        }
      }
      return true;
    };

    // Index static time points
    const staticTimes = new Set<Ms>([0, D]);
    const switchesByTime = new Map<Ms, { action: TimelineAction; actionIndex: number }[]>();
    const startsByTime = new Map<Ms, { action: TimelineAction; actionIndex: number }[]>();
    const endsByTime = new Map<Ms, { action: TimelineAction; actionIndex: number }[]>();
    const hitsByTime = new Map<Ms, ResolvedHitInfo[]>();
    const endAtByTime = new Map<Ms, BuffRuntime[]>();
    const explicitTriggersByTime = new Map<Ms, { rt: BuffRuntime; durationMs: Ms }[]>();

    const pushMap = <T,>(map: Map<Ms, T[]>, t: Ms, val: T): void => {
      staticTimes.add(t);
      let arr = map.get(t);
      if (!arr) {
        arr = [];
        map.set(t, arr);
      }
      arr.push(val);
    };

    for (let i = 0; i < timeline.actions.length; i++) {
      const a = timeline.actions[i]!;
      if (a.type === 'switch') {
        pushMap(switchesByTime, a.startMs, { action: a, actionIndex: i });
      } else {
        pushMap(startsByTime, a.startMs, { action: a, actionIndex: i });
        pushMap(endsByTime, a.endMs, { action: a, actionIndex: i });
      }
    }

    for (const h of resolvedHits) {
      pushMap(hitsByTime, h.hitAtMs, h);
    }
    for (const list of hitsByTime.values()) {
      list.sort((a, b) => a.actionIndex - b.actionIndex || a.hitIndex - b.hitIndex);
    }

    for (const rt of runtimes) {
      const b = rt.cfg.buff;
      if (b.trigger.kind === 'window') {
        pushMap(explicitTriggersByTime, b.trigger.startMs, {
          rt,
          durationMs: b.trigger.endMs - b.trigger.startMs,
        });
      } else if (b.trigger.kind === 'at') {
        for (const tm of b.trigger.timesMs) {
          pushMap(explicitTriggersByTime, tm, { rt, durationMs: b.trigger.durationMs });
        }
      }
      if (b.endOn !== undefined) {
        for (const cond of b.endOn) {
          if (cond.kind === 'at') {
            pushMap(endAtByTime, cond.atMs, rt);
          }
        }
      }
    }

    interface DelayedTrigger {
      atMs: Ms;
      actionIndex: number;
      hitIndex: number;
      buffIndex: number;
      rt: BuffRuntime;
      durationMs: Ms;
      actionId?: Id;
      hitId?: Id;
    }
    const delayedByTime = new Map<Ms, DelayedTrigger[]>();

    const handleEventEndAndTrigger = (
      event: 'start' | 'hit' | 'end' | 'switch',
      t: Ms,
      phase: number,
      ctx: {
        actionId?: Id;
        actionIndex: number;
        hitIndex: number;
        characterId?: Id;
        actionKind?: TimelineActionKind;
        hitId?: Id;
      },
    ): void => {
      // First: matching endOn
      for (const rt of runtimes) {
        const endOn = rt.cfg.buff.endOn;
        if (!endOn) continue;
        let matched = false;
        for (const cond of endOn) {
          if (cond.kind === 'event' && eventMatchHit(cond.on, event, ctx)) {
            matched = true;
            break;
          }
        }
        if (matched) {
          countEvent();
          if (rt.instances.length > 0) {
            rt.instances = [];
            syncSegment(rt, t, 'end');
            pushTrace({
              tMs: t,
              phase,
              buffId: rt.cfg.buff.id,
              actionId: ctx.actionId,
              hitId: ctx.hitId,
              change: 'end',
              stacksAfter: 0,
            });
          }
        }
      }

      // Second: matching trigger
      for (const rt of runtimes) {
        const trig = rt.cfg.buff.trigger;
        if (trig.kind !== 'event') continue;
        if (!eventMatchHit(trig.on, event, ctx)) continue;

        countEvent();
        const delay = trig.delayMs ?? 0;
        const arriveAt = t + delay;
        if (arriveAt >= D) {
          warnBeyondEnd(rt.cfg.buff.id);
          continue;
        }
        if (delay === 0) {
          applyBuffTrigger(rt, t, trig.durationMs, phase, ctx.actionId, ctx.hitId);
        } else {
          let list = delayedByTime.get(arriveAt);
          if (!list) {
            list = [];
            delayedByTime.set(arriveAt, list);
          }
          list.push({
            atMs: arriveAt,
            actionIndex: ctx.actionIndex,
            hitIndex: ctx.hitIndex,
            buffIndex: rt.cfg.buffIndex,
            rt,
            durationMs: trig.durationMs,
            actionId: ctx.actionId,
            hitId: ctx.hitId,
          });
        }
      }
    };

    const sortedStatic = [...staticTimes].sort((a, b) => a - b);
    let staticPtr = 0;

    let activeCharacterId: Id | undefined = timeline.initialActiveId ?? initialCharacterId;
    let presenceStartMs: Ms = 0;

    const states: TimelineState[] = [];
    const hitStates = new Map<string, TimelineState>();
    let totalActiveEntries = 0;

    const snapshotState = (t: Ms): TimelineState => {
      const active: ActiveBuffState[] = [];
      for (const rt of runtimes) {
        if (rt.instances.length === 0) continue;
        let nextExp = Infinity;
        for (const inst of rt.instances) {
          if (inst.expiresAtMs < nextExp) nextExp = inst.expiresAtMs;
        }
        const entry: ActiveBuffState = {
          buffId: rt.cfg.buff.id,
          stacks: totalStacks(rt),
          nextExpiryMs: nextExp,
        };
        if (rt.cfg.modifierId !== undefined) entry.modifierId = rt.cfg.modifierId;
        active.push(entry);
      }
      const st: TimelineState = { tMs: t, active };
      if (activeCharacterId !== undefined) st.activeCharacterId = activeCharacterId;
      return st;
    };

    const nextPendingTime = (afterMs: Ms): Ms | undefined => {
      let best: Ms | undefined;
      while (staticPtr < sortedStatic.length && sortedStatic[staticPtr]! <= afterMs) {
        staticPtr++;
      }
      if (staticPtr < sortedStatic.length) {
        best = sortedStatic[staticPtr]!;
      }
      for (const dt of delayedByTime.keys()) {
        if (dt > afterMs && dt <= D && (best === undefined || dt < best)) {
          best = dt;
        }
      }
      for (const rt of runtimes) {
        for (const inst of rt.instances) {
          if (inst.expiresAtMs > afterMs && inst.expiresAtMs <= D) {
            if (best === undefined || inst.expiresAtMs < best) best = inst.expiresAtMs;
          }
          if (inst.nextDecayAtMs !== undefined && inst.nextDecayAtMs > afterMs && inst.nextDecayAtMs <= D) {
            if (best === undefined || inst.nextDecayAtMs < best) best = inst.nextDecayAtMs;
          }
        }
      }
      return best;
    };

    let currentT: Ms | undefined = 0;
    while (currentT !== undefined && currentT <= D) {
      const t = currentT;

      // Phase 1: Natural expiry and interval decay (by buffs array order)
      for (const rt of runtimes) {
        if (rt.instances.length === 0) continue;
        // 1a. Expiry at t
        let expiredAny = false;
        const kept: BuffInstance[] = [];
        for (const inst of rt.instances) {
          if (inst.expiresAtMs === t) {
            expiredAny = true;
          } else {
            kept.push(inst);
          }
        }
        if (expiredAny) {
          countEvent();
          rt.instances = kept;
          normalizeNonStacking(rt);
          syncSegment(rt, t, 'expire');
          pushTrace({
            tMs: t,
            phase: 1,
            buffId: rt.cfg.buff.id,
            change: 'expire',
            stacksAfter: totalStacks(rt),
          });
        }

        // 1b. Interval decay at t
        if (rt.instances.length > 0 && rt.cfg.decay.kind === 'interval') {
          const decayCfg = rt.cfg.decay;
          let decayedAny = false;
          for (const inst of rt.instances) {
            if (inst.nextDecayAtMs === t) {
              decayedAny = true;
              break;
            }
          }
          if (decayedAny) {
            countEvent();
            consumeStacksFifo(rt, decayCfg.amount);
            for (const inst of rt.instances) {
              if (inst.nextDecayAtMs === t) {
                const nextT = t + decayCfg.intervalMs;
                inst.nextDecayAtMs = nextT < inst.expiresAtMs ? nextT : undefined;
              }
            }
            syncSegment(rt, t, 'decay');
            pushTrace({
              tMs: t,
              phase: 1,
              buffId: rt.cfg.buff.id,
              change: 'decay',
              stacksAfter: totalStacks(rt),
            });
          }
        }
      }

      // Phase 2: endOn.kind === 'at' at t (legal even at t === D)
      const endAtList = endAtByTime.get(t);
      if (endAtList) {
        for (const rt of endAtList) {
          countEvent();
          if (rt.instances.length > 0) {
            rt.instances = [];
            syncSegment(rt, t, 'end');
            pushTrace({
              tMs: t,
              phase: 2,
              buffId: rt.cfg.buff.id,
              change: 'end',
              stacksAfter: 0,
            });
          }
        }
      }

      if (t < D) {
        // Phase 3: Switch events
        const switches = switchesByTime.get(t);
        if (switches) {
          for (const { action, actionIndex } of switches) {
            countEvent();
            if (action.characterId === activeCharacterId) continue; // No-op switch to self
            const prevChar = activeCharacterId;
            if (prevChar !== undefined && t > presenceStartMs) {
              pushPresence({ characterId: prevChar, startMs: presenceStartMs, endMs: t });
            }
            activeCharacterId = action.characterId;
            presenceStartMs = t;
            pushTrace({ tMs: t, phase: 3, actionId: action.id, change: 'switch' });

            // Switch terminations
            for (const rt of runtimes) {
              if (rt.instances.length === 0) continue;
              const remove =
                rt.cfg.switchMode === 'removeOnAnySwitch' ||
                (rt.cfg.switchMode === 'removeOnLeave' && rt.cfg.switchCharId === prevChar);
              if (remove) {
                countEvent();
                rt.instances = [];
                syncSegment(rt, t, 'switch');
                pushTrace({
                  tMs: t,
                  phase: 3,
                  buffId: rt.cfg.buff.id,
                  actionId: action.id,
                  change: 'switch',
                  stacksAfter: 0,
                });
              }
            }

            // Switch event endOn & triggers (characterId matches newly active character)
            handleEventEndAndTrigger('switch', t, 3, {
              actionId: action.id,
              actionIndex,
              hitIndex: -1,
              characterId: activeCharacterId,
            });
          }
        }

        // Phase 4: Explicit window starts and `at` explicit times
        const expTriggers = explicitTriggersByTime.get(t);
        if (expTriggers) {
          for (const item of expTriggers) {
            countEvent();
            applyBuffTrigger(item.rt, t, item.durationMs, 4);
          }
        }

        // Phase 5: Action start events
        const starts = startsByTime.get(t);
        if (starts) {
          for (const { action, actionIndex } of starts) {
            countEvent();
            if (
              action.type === 'damage' &&
              activeCharacterId !== undefined &&
              action.characterId !== activeCharacterId
            ) {
              warnOffField(action.id, action.characterId);
            }
            handleEventEndAndTrigger('start', t, 5, {
              actionId: action.id,
              actionIndex,
              hitIndex: -1,
              characterId: action.characterId,
              actionKind: action.type === 'switch' ? undefined : action.kind,
            });
          }
        }

        // Phase 6: Delayed triggers arriving at t
        const delayed = delayedByTime.get(t);
        if (delayed) {
          delayedByTime.delete(t);
          delayed.sort(
            (a, b) =>
              a.actionIndex - b.actionIndex ||
              a.hitIndex - b.hitIndex ||
              a.buffIndex - b.buffIndex,
          );
          for (const d of delayed) {
            applyBuffTrigger(d.rt, t, d.durationMs, 6, d.actionId, d.hitId);
          }
        }

        // Phase 7: Hits at t
        const hits = hitsByTime.get(t);
        if (hits) {
          for (const h of hits) {
            countEvent();
            const hitCtx = {
              actionId: h.action.id,
              actionIndex: h.actionIndex,
              hitIndex: h.hitIndex,
              characterId: h.action.characterId,
              actionKind: h.action.kind,
              hitId: h.hitId,
            };

            // 7a. beforeHit consume
            for (const rt of runtimes) {
              const c = rt.cfg.buff.consume;
              if (!c || rt.cfg.consumeTiming !== 'beforeHit') continue;
              if (!eventMatchHit(c.on, 'hit', hitCtx)) continue;
              countEvent();
              if (consumeStacksFifo(rt, c.amount)) {
                syncSegment(rt, t, 'consume');
                pushTrace({
                  tMs: t,
                  phase: 7,
                  buffId: rt.cfg.buff.id,
                  actionId: h.action.id,
                  hitId: h.hitId,
                  change: 'consume',
                  stacksAfter: totalStacks(rt),
                });
              }
            }

            // 7b. Sample hit state
            const sampled = snapshotState(t);
            totalActiveEntries += sampled.active.length;
            if (totalActiveEntries > TIMELINE_MAX_ACTIVE_ENTRIES) {
              throw new TimelineLimitError(
                `timeline: 状态快照 Buff 条目总量超过上限 ${TIMELINE_MAX_ACTIVE_ENTRIES}`,
              );
            }
            hitStates.set(JSON.stringify([h.action.id, h.hitId]), sampled);

            // 7c. afterHit consume
            for (const rt of runtimes) {
              const c = rt.cfg.buff.consume;
              if (!c || rt.cfg.consumeTiming !== 'afterHit') continue;
              if (!eventMatchHit(c.on, 'hit', hitCtx)) continue;
              countEvent();
              if (consumeStacksFifo(rt, c.amount)) {
                syncSegment(rt, t, 'consume');
                pushTrace({
                  tMs: t,
                  phase: 7,
                  buffId: rt.cfg.buff.id,
                  actionId: h.action.id,
                  hitId: h.hitId,
                  change: 'consume',
                  stacksAfter: totalStacks(rt),
                });
              }
            }

            // 7d & 7e. Matching endOn then trigger for this hit
            handleEventEndAndTrigger('hit', t, 7, hitCtx);
          }
        }
      }

      // Phase 8: Action end events (executes at t <= D, including t === D)
      const ends = endsByTime.get(t);
      if (ends) {
        for (const { action, actionIndex } of ends) {
          countEvent();
          handleEventEndAndTrigger('end', t, 8, {
            actionId: action.id,
            actionIndex,
            hitIndex: -1,
            characterId: action.characterId,
            actionKind: action.type === 'switch' ? undefined : action.kind,
          });
        }
      }

      // Cycle close after Phase 8 at t === D (§2.6.1)
      if (t === D) {
        for (const rt of runtimes) {
          if (rt.instances.length > 0) {
            rt.instances = [];
            syncSegment(rt, D, 'cycleEnd');
          }
        }
        if (activeCharacterId !== undefined && D > presenceStartMs) {
          pushPresence({ characterId: activeCharacterId, startMs: presenceStartMs, endMs: D });
        }
      }

      // Save post-timestamp state only if it changed (or first state)
      const endState = snapshotState(t);
      const prevState = states.length > 0 ? states[states.length - 1] : undefined;
      if (prevState === undefined || !statesEqual(prevState, endState)) {
        if (states.length >= TIMELINE_MAX_STATES) {
          throw new TimelineLimitError(`timeline: 状态快照数超过上限 ${TIMELINE_MAX_STATES}`);
        }
        totalActiveEntries += endState.active.length;
        if (totalActiveEntries > TIMELINE_MAX_ACTIVE_ENTRIES) {
          throw new TimelineLimitError(
            `timeline: 状态快照 Buff 条目总量超过上限 ${TIMELINE_MAX_ACTIVE_ENTRIES}`,
          );
        }
        states.push(endState);
      }

      if (t === D) break;
      currentT = nextPendingTime(t);
    }

    const unverified = buildUnverifiedList(buckets);
    const dedupedIssues = dedupeIssues(issues);
    const warnCount = dedupedIssues.filter((i) => i.level === 'warn').length;
    if (dedupedIssues.length > TIMELINE_MAX_ISSUES || warnCount > TIMELINE_MAX_WARNINGS) {
      throw new TimelineLimitError(`timeline: 问题或警告条数超过上限 ${TIMELINE_MAX_ISSUES}`);
    }

    return {
      ok: true,
      issues: dedupedIssues,
      trace,
      states,
      hitStates,
      segments,
      presence,
      unverified,
      resolvedHits,
    };
  } catch (err) {
    if (err instanceof TimelineLimitError) {
      return {
        ok: false,
        issues: [{ level: 'error', code: err.code, message: err.message }],
        trace: [],
        states: [],
        hitStates: new Map(),
        segments: [],
        presence: [],
        unverified: [],
        resolvedHits: [],
      };
    }
    throw err;
  }
}

/**
 * Compile a timeline into discrete states, hit-sampling states, and trace events.
 * Callers must pass `initialCharacterId = input.main.characterId`.
 */
export function compileTimeline(
  timeline: TimelineSpec,
  policies?: Record<string, PolicyValue>,
  initialCharacterId?: Id,
): CompiledTimeline {
  const compiled = compileTimelineInternal(timeline, policies, initialCharacterId);
  return {
    issues: compiled.issues,
    trace: compiled.trace,
    states: compiled.states,
    hitStates: compiled.hitStates,
  };
}

/**
 * Query the resolved state at timestamp `tMs` after all events at `tMs` have been processed.
 * Pure function; throws with deterministic error code on invalid input or out-of-range `tMs`.
 */
export function resolveActiveState(
  timeline: TimelineSpec,
  tMs: Ms,
  policies?: Record<string, PolicyValue>,
  initialCharacterId?: Id,
): TimelineState {
  const compiled = compileTimelineInternal(timeline, policies, initialCharacterId);
  if (!compiled.ok) {
    const first = compiled.issues.find((i) => i.level === 'error') ?? compiled.issues[0];
    throw new TimelineCompileError(
      first?.code ?? 'timeline.schema',
      first?.message ?? 'timeline: 编译失败',
    );
  }
  if (!Number.isFinite(tMs) || !Number.isInteger(tMs) || tMs < 0 || tMs > timeline.durationMs) {
    throw new TimelineCompileError(
      'timeline.time-invalid',
      `timeline: 查询时刻 ${String(tMs)} 超出有效范围 [0, ${timeline.durationMs}]`,
    );
  }

  // Binary search in compiled.states for greatest state.tMs <= tMs
  const states = compiled.states;
  let lo = 0;
  let hi = states.length - 1;
  let ans = 0;
  while (lo <= hi) {
    const mid = (lo + hi) >>> 1;
    if (states[mid]!.tMs <= tMs) {
      ans = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  const found = states[ans]!;
  const result: TimelineState = {
    tMs,
    active: found.active,
  };
  if (found.activeCharacterId !== undefined) {
    result.activeCharacterId = found.activeCharacterId;
  }
  return result;
}

/**
 * Full timeline evaluation entry point.
 * Enforces entry pre-checks (action exclusivity -> structure -> reference -> plugin base validation),
 * compiles the timeline, projects each hit onto the existing `evaluate` kernel, and aggregates total/DPS.
 */
export function evaluateTimeline(
  plugin: GamePlugin,
  data: GameData,
  input: CalcInput,
  options: EvaluateOptions = {},
): TimelineResult {
  const rawTimeline = (input as { timeline?: unknown }).timeline;
  const fallbackDuration =
    rawTimeline !== null &&
    typeof rawTimeline === 'object' &&
    typeof (rawTimeline as { durationMs?: unknown }).durationMs === 'number' &&
    Number.isFinite((rawTimeline as { durationMs?: unknown }).durationMs)
      ? ((rawTimeline as { durationMs: number }).durationMs)
      : 0;

  // Entry check 1: action exclusivity on ALL original rotation steps.
  const exclusivityIssues = checkRotationActionExclusivity(input);
  if (exclusivityIssues.length > 0) {
    return emptyFailure(fallbackDuration, exclusivityIssues);
  }

  // Entry check 2a: Timeline structural validation.
  const structIssues = validateTimelineStructure(rawTimeline);
  if (structIssues.length > 0) {
    return emptyFailure(
      fallbackDuration,
      structIssues.map((s) => ({ level: 'error' as const, code: s.code, message: s.message })),
    );
  }

  const timeline = input.timeline!;
  const original = withoutTimeline(input);

  // Cache plugin.collectModifiers once for the whole timeline evaluation.
  const cachedGlobalPluginMods = plugin.collectModifiers(original, data);

  // Entry check 2b: Reference validation.
  const refCheck = validateTimelineReferences(original, data, timeline, cachedGlobalPluginMods);
  if (refCheck.issues.length > 0) {
    return emptyFailure(timeline.durationMs, [...refCheck.issues, ...refCheck.warnings]);
  }

  // Entry check 2c: Dynamic effect step classification (§2.8.1).
  const dynamicClass = classifyDynamicEffectSteps(original, timeline);
  if (dynamicClass.issues.length > 0) {
    return emptyFailure(timeline.durationMs, [...dynamicClass.issues, ...refCheck.warnings]);
  }

  // Entry check 3: Base build validation (whole-rotation context, deferring fully dynamic effect steps).
  const baseIssues =
    typeof plugin.validateTimelineBase === 'function'
      ? plugin.validateTimelineBase(original, data, dynamicClass.deferredSteps)
      : plugin.validate(original, data);

  if (baseIssues.some((i) => i.level === 'error')) {
    return emptyFailure(timeline.durationMs, [...baseIssues, ...refCheck.warnings]);
  }

  // Compile timeline
  const compiled = compileTimelineInternal(timeline, input.policies, input.main.characterId);
  if (!compiled.ok) {
    return emptyFailure(timeline.durationMs, [...baseIssues, ...refCheck.warnings, ...compiled.issues]);
  }

  const allIssues: Issue[] = [...baseIssues, ...refCheck.warnings, ...compiled.issues];

  // Coverage warning: check unreferenced rotation step occurrences (§2.3)
  const coveredOcc = new Set<string>();
  for (const a of timeline.actions) {
    if (a.type === 'damage' && a.deletedStep === undefined && a.stepIndex !== undefined) {
      coveredOcc.add(`${a.stepIndex}:${a.occurrence}`);
    }
  }
  let uncoveredCount = 0;
  for (let sIdx = 0; sIdx < original.rotation.steps.length; sIdx++) {
    const step = original.rotation.steps[sIdx]!;
    for (let occ = 0; occ < step.count; occ++) {
      if (!coveredOcc.has(`${sIdx}:${occ}`)) uncoveredCount++;
    }
  }
  if (uncoveredCount > 0) {
    allIssues.push({
      level: 'warn',
      code: 'timeline.coverage',
      message: `原轮换有 ${uncoveredCount} 次步骤使用未编入时间轴，未计入时间轴总伤`,
    });
  }

  // Split-hits warning (§2.3)
  for (const a of timeline.actions) {
    if (a.type === 'damage') {
      const isSingleDefault = a.hits.length === 1 && a.hits[0]!.hitLabel === undefined;
      if (!isSingleDefault) {
        allIssues.push({
          level: 'warn',
          code: 'timeline.split-hits',
          message: `动作 ${a.id} 使用了拆分采样，结果可能与合并计算不同`,
        });
      }
    }
  }

  // Evaluate hits in chronological order (tie-break: actionIndex -> hitIndex)
  const orderedHits = [...compiled.resolvedHits].sort(
    (a, b) => a.hitAtMs - b.hitAtMs || a.actionIndex - b.actionIndex || a.hitIndex - b.hitIndex,
  );

  const hitsByActionId = new Map<Id, TimelineHitResult[]>();
  let totalNoCrit = 0;
  let totalCrit = 0;
  let totalExpected = 0;
  let cumulativeBytes = 0;
  const encoder = new TextEncoder();

  for (const h of orderedHits) {
    const stateKey = JSON.stringify([h.action.id, h.hitId]);
    const sampledState = compiled.hitStates.get(stateKey);
    const activeBuffs = sampledState?.active ?? [];

    const evaluated = evaluateProjectedHit({
      plugin,
      data,
      original,
      timeline,
      action: h.action,
      hit: h.action.hits[h.hitIndex]!,
      activeBuffs,
      cachedGlobalPluginMods,
      deferredEffectSteps: dynamicClass.deferredSteps,
      options,
    });

    if (!evaluated.ok || !evaluated.step) {
      return emptyFailure(timeline.durationMs, [...allIssues, ...evaluated.issues]);
    }

    for (const iss of evaluated.issues) allIssues.push(iss);

    const dmg = evaluated.step.single;
    totalNoCrit += dmg.noCrit;
    totalCrit += dmg.crit;
    totalExpected += dmg.expected;

    if (!Number.isFinite(totalNoCrit) || !Number.isFinite(totalCrit) || !Number.isFinite(totalExpected)) {
      return emptyFailure(timeline.durationMs, [
        ...allIssues,
        {
          level: 'error',
          code: 'engine.non-finite',
          message: `动作 ${h.action.id} 命中 ${h.hitId}：时间轴累计伤害溢出或为非有限数`,
        },
      ]);
    }

    const hitRes: TimelineHitResult = {
      actionId: h.action.id,
      hitId: h.hitId,
      stepIndex: h.action.stepIndex!,
      occurrence: h.action.occurrence,
      hitAtMs: h.hitAtMs,
      ...(h.hitLabel !== undefined ? { hitLabel: h.hitLabel } : {}),
      damage: dmg,
      step: evaluated.step,
      activeBuffs,
      appliedBuffIds: evaluated.appliedBuffIds,
      blockedBuffs: evaluated.blockedBuffs,
      projectedModifiers: [...evaluated.projectedModifiers],
    };

    cumulativeBytes += encoder.encode(JSON.stringify(hitRes)).length;
    if (cumulativeBytes > TIMELINE_MAX_RESULT_BYTES) {
      return emptyFailure(timeline.durationMs, [
        {
          level: 'error',
          code: 'timeline.limit',
          message: `timeline: 计算结果序列化体积超过上限 32 MiB`,
        },
      ]);
    }

    let arr = hitsByActionId.get(h.action.id);
    if (!arr) {
      arr = [];
      hitsByActionId.set(h.action.id, arr);
    }
    arr.push(hitRes);
  }

  // Build action results in original `timeline.actions` order (§2.3 & §2.8)
  const actionResults: TimelineActionResult[] = timeline.actions.map((a) => {
    if (a.type !== 'damage') {
      return {
        actionId: a.id,
        type: a.type,
        startMs: a.startMs,
        endMs: a.endMs,
        damage: { noCrit: 0, crit: 0, expected: 0 },
        hits: [],
      };
    }
    const hits = (hitsByActionId.get(a.id) ?? []).sort(
      (x, y) => x.hitAtMs - y.hitAtMs,
    );
    let noCrit = 0;
    let crit = 0;
    let expected = 0;
    for (const hr of hits) {
      noCrit += hr.damage.noCrit;
      crit += hr.damage.crit;
      expected += hr.damage.expected;
    }
    return {
      actionId: a.id,
      type: a.type,
      startMs: a.startMs,
      endMs: a.endMs,
      damage: { noCrit, crit, expected },
      hits,
    };
  });

  const durationSec = timeline.durationMs / 1000;
  const total: DamageTriple = { noCrit: totalNoCrit, crit: totalCrit, expected: totalExpected };
  const dps: DamageTriple = {
    noCrit: totalNoCrit / durationSec,
    crit: totalCrit / durationSec,
    expected: totalExpected / durationSec,
  };

  if (!Number.isFinite(dps.noCrit) || !Number.isFinite(dps.crit) || !Number.isFinite(dps.expected)) {
    return emptyFailure(timeline.durationMs, [
      ...allIssues,
      { level: 'error', code: 'engine.non-finite', message: 'timeline: DPS 计算结果为非有限数' },
    ]);
  }

  const dedupedIssues = dedupeIssues(allIssues);
  const warnings = dedupedIssues.filter((i) => i.level === 'warn').map((i) => `${i.code}: ${i.message}`);
  if (dedupedIssues.length > TIMELINE_MAX_ISSUES || warnings.length > TIMELINE_MAX_WARNINGS) {
    return emptyFailure(timeline.durationMs, [
      {
        level: 'error',
        code: 'timeline.limit',
        message: `timeline: 问题或警告条数超过上限 ${TIMELINE_MAX_ISSUES}`,
      },
    ]);
  }

  const finalResult: TimelineResult = {
    ok: true,
    durationMs: timeline.durationMs,
    total,
    dps,
    actions: actionResults,
    segments: compiled.segments,
    presence: compiled.presence,
    trace: compiled.trace,
    unverified: compiled.unverified,
    warnings,
    issues: dedupedIssues,
  };

  const finalBytes = encoder.encode(JSON.stringify(finalResult)).length;
  if (finalBytes > TIMELINE_MAX_RESULT_BYTES) {
    return emptyFailure(timeline.durationMs, [
      {
        level: 'error',
        code: 'timeline.limit',
        message: 'timeline: 计算结果序列化体积超过上限 32 MiB',
      },
    ]);
  }

  return finalResult;
}
