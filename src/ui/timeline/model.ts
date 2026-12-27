// View-model projection, time parsing/formatting, dependency analysis, and
// invalid-reference helpers for the timeline editor. Pure display/edit helpers;
// no damage calculation happens here.

import { getCatalogued } from '../../catalog';
import type {
  TimelineActionResult,
  TimelineBuffSegment,
  TimelineHitResult,
  TimelinePresenceSegment,
  TimelineResult,
  TimelineSegmentEndReason,
} from '../../engine/timeline';
import type { GamePlugin, Issue } from '../../engine/types';
import {
  TIMELINE_MAX_DURATION_MS,
  type Ms,
  type TimelineAction,
  type TimelineBuffWindow,
  type TimelineDamageAction,
  type TimelineEventMatch,
  type TimelineSpec,
} from '../../schema/timeline';
import type { CalcInput, GameData, Id } from '../../schema/types';

export type TimelineUnit = 'ms' | 's';

export interface TimeParseOk {
  ok: true;
  ms: Ms;
}

export interface TimeParseErr {
  ok: false;
  code: 'required' | 'format' | 'limit';
  message: string;
}

export type TimeParseResult = TimeParseOk | TimeParseErr;

const MS_RE = /^[0-9]+$/;
const SEC_RE = /^[0-9]+(\.[0-9]{1,3})?$/;

/**
 * Parse a user-entered time string into integer milliseconds without floating-point
 * multiplication. Leading/trailing whitespace is trimmed; empty string reports
 * `required`; negative, scientific notation, leading '+', trailing '.', leading '.',
 * commas, or >3 decimal places are rejected.
 */
export function parseTimeInput(raw: string, unit: TimelineUnit): TimeParseResult {
  const trimmed = raw.trim();
  if (trimmed === '') {
    return { ok: false, code: 'required', message: '请填写时间。' };
  }
  let ms: number;
  if (unit === 'ms') {
    if (!MS_RE.test(trimmed)) {
      return {
        ok: false,
        code: 'format',
        message: '请输入非负整数毫秒，例如 1500。',
      };
    }
    ms = Number(trimmed);
  } else {
    if (!SEC_RE.test(trimmed)) {
      return {
        ok: false,
        code: 'format',
        message: '请输入非负秒数，最多三位小数，例如 1.5。',
      };
    }
    const dot = trimmed.indexOf('.');
    if (dot === -1) {
      ms = Number(trimmed) * 1000;
    } else {
      const whole = Number(trimmed.slice(0, dot));
      const frac = trimmed.slice(dot + 1).padEnd(3, '0');
      ms = whole * 1000 + Number(frac);
    }
  }
  if (!Number.isSafeInteger(ms) || ms < 0) {
    return { ok: false, code: 'format', message: '时间格式无效。' };
  }
  if (ms > TIMELINE_MAX_DURATION_MS) {
    return {
      ok: false,
      code: 'limit',
      message: `时间不能超过 ${TIMELINE_MAX_DURATION_MS.toLocaleString('en-US')} 毫秒（3600 秒）。`,
    };
  }
  return { ok: true, ms };
}

/** Format integer milliseconds for an input box in the chosen display unit. */
export function formatTimeValue(ms: Ms, unit: TimelineUnit): string {
  if (unit === 'ms') return String(ms);
  const whole = Math.floor(ms / 1000);
  const rem = ms % 1000;
  if (rem === 0) return String(whole);
  const frac = String(rem).padStart(3, '0').replace(/0+$/, '');
  return `${whole}.${frac}`;
}

/** Format integer milliseconds with a Chinese unit suffix. */
export function formatTimeWithUnit(ms: Ms, unit: TimelineUnit): string {
  return unit === 'ms' ? `${ms} 毫秒` : `${formatTimeValue(ms, 's')} 秒`;
}

/** Conversion hint shown beneath a time input (`= 1.5 秒` or `= 1500 毫秒`). */
export function formatTimeAlt(ms: Ms, unit: TimelineUnit): string {
  return unit === 'ms'
    ? `= ${formatTimeValue(ms, 's')} 秒`
    : `= ${ms} 毫秒`;
}

/* ---------- View Model ---------- */

export interface TimelinePresenceBlockVM {
  characterId: Id;
  label: string;
  startMs: Ms;
  endMs: Ms;
}

export interface TimelineBlockVM {
  id: string;
  buffId: Id;
  label: string;
  startMs: Ms;
  endMs: Ms;
  stacks: number;
  endReason: TimelineSegmentEndReason;
  clampedToCycleEnd: boolean;
  unverified: boolean;
  draggable: boolean;
  triggerKind: TimelineBuffWindow['trigger']['kind'];
}

export interface TimelineMarkerVM {
  id: string;
  actionId: Id;
  hitId?: Id;
  label: string;
  type: TimelineAction['type'];
  kind?: string;
  timeMs: Ms;
  unverified: boolean;
  invalidRef: boolean;
  hitResult?: TimelineHitResult;
}

export interface TimelineTrackVM {
  id: string;
  kind: 'presence' | 'actions' | 'buffs';
  label: string;
  blocks: TimelineBlockVM[];
  presenceBlocks: TimelinePresenceBlockVM[];
  markers: TimelineMarkerVM[];
  hasStacking?: boolean;
  maxStacks?: number;
}

export interface TimelineTableRowVM {
  id: string;
  category: '在场角色' | '动作' | '命中' | 'Buff' | '失效引用';
  label: string;
  startMs: Ms | null;
  endMs: Ms | null;
  stacks?: number;
  endReason?: string;
  unverified: boolean;
  invalidRef: boolean;
  targetElementId?: string;
}

export const END_REASON_LABEL: Record<TimelineSegmentEndReason, string> = {
  expire: '自然到期',
  decay: '衰减清零',
  end: '提前终止',
  consume: '命中消耗',
  switch: '切人移除',
  cycleEnd: '显示至周期结束',
  change: '层数变化',
};

export const BLOCKED_REASON_LABEL: Record<string, string> = {
  toggle: '原步骤未开启该修饰器',
  tags: '不适用于本次命中的标签',
  condition: '未满足生效条件',
  'other-step': '该 Buff 绑定在其他步骤',
};

export const ACTION_TYPE_LABEL: Record<TimelineAction['type'], string> = {
  damage: '伤害动作',
  trigger: '触发动作',
  switch: '切换角色',
};

export const SOURCE_KIND_LABEL: Record<TimelineBuffWindow['source']['kind'], string> = {
  character: '角色',
  weapon: '武器',
  echo: '声骸',
  set: '套装',
  teammate: '队友',
  enemy: '敌人',
  manual: '手动标注',
};

export function characterName(data: GameData, id: Id): string {
  return getCatalogued(data.characters, id)?.name ?? id;
}

export function stepLabel(data: GameData, input: CalcInput, stepIndex: number): string {
  const step = input.rotation.steps[stepIndex];
  if (!step) return `第 ${stepIndex + 1} 步`;
  if (step.action.skillId) {
    const ch = getCatalogued(data.characters, input.main.characterId);
    const skill = ch?.skills.find((s) => s.id === step.action.skillId);
    return `第 ${stepIndex + 1} 步 · ${skill?.name ?? step.action.skillId}`;
  }
  if (step.action.effectId) {
    const eff = data.effects?.[step.action.effectId];
    return `第 ${stepIndex + 1} 步 · ${eff?.name ?? step.action.effectId}`;
  }
  return `第 ${stepIndex + 1} 步 · ${step.action.id}`;
}

export function actionLabel(action: TimelineAction, data: GameData, input: CalcInput): string {
  if (action.type === 'switch') {
    return `切人 → ${characterName(data, action.characterId)}`;
  }
  if (action.type === 'trigger') {
    return `触发 · ${action.id}`;
  }
  if (action.deletedStep) {
    return `${action.id}（引用已失效）`;
  }
  if (action.stepIndex !== undefined) {
    return `${stepLabel(data, input, action.stepIndex)}（第 ${action.occurrence + 1} 次）`;
  }
  return action.id;
}

function sourceGroupKey(buff: TimelineBuffWindow, data: GameData): { key: string; label: string } {
  const s = buff.source;
  switch (s.kind) {
    case 'character':
      return { key: `character:${s.characterId}`, label: `Buff · 角色 ${characterName(data, s.characterId)}` };
    case 'teammate':
      return { key: `teammate:${s.characterId}`, label: `Buff · 队友 ${characterName(data, s.characterId)}` };
    case 'weapon': {
      const w = getCatalogued(data.weapons, s.weaponId);
      return { key: `weapon:${s.weaponId}`, label: `Buff · 武器 ${w?.name ?? s.weaponId}` };
    }
    case 'echo':
      return { key: `echo:${s.characterId}:${s.echoIndex}`, label: `Buff · 声骸 #${s.echoIndex + 1}` };
    case 'set': {
      const set = getCatalogued(data.echoSets, s.setId);
      return { key: `set:${s.setId}`, label: `Buff · 套装 ${set?.name ?? s.setId}` };
    }
    case 'enemy':
      return { key: 'enemy', label: 'Buff · 敌人' };
    case 'manual':
      return { key: 'manual', label: 'Buff · 手动标注' };
  }
}

export function buildTimelineTracks(
  timeline: TimelineSpec,
  result: TimelineResult | undefined,
  data: GameData,
  input: CalcInput,
  plugin: GamePlugin,
): TimelineTrackVM[] {
  const tracks: TimelineTrackVM[] = [];

  // 1. Presence track: uses presenceBlocks exclusively; blocks is always empty.
  const presenceBlocks: TimelinePresenceBlockVM[] = (result?.ok ? result.presence : []).map(
    (p: TimelinePresenceSegment) => ({
      characterId: p.characterId,
      label: characterName(data, p.characterId),
      startMs: p.startMs,
      endMs: p.endMs,
    }),
  );
  tracks.push({
    id: 'presence',
    kind: 'presence',
    label: '在场角色',
    blocks: [],
    presenceBlocks,
    markers: [],
  });

  // Unverified sets by actionId / buffId from engine result
  const unverifiedActions = new Set<string>();
  const unverifiedBuffs = new Set<string>();
  for (const u of result?.unverified ?? []) {
    for (const id of u.actionIds) unverifiedActions.add(id);
    for (const id of u.buffIds) unverifiedBuffs.add(id);
  }

  // Hit results indexed by actionId + hitId
  const hitMap = new Map<string, TimelineHitResult>();
  for (const ar of (result?.ok ? result.actions : []) as TimelineActionResult[]) {
    for (const h of ar.hits) hitMap.set(`${ar.actionId}::${h.hitId}`, h);
  }

  // 2. Action tracks per character
  const partyIds = [input.main.characterId, ...input.teammates.map((t) => t.characterId)];
  const actionCharIds = [...new Set([...partyIds, ...timeline.actions.map((a) => a.characterId)])];
  for (const charId of actionCharIds) {
    const charActions = timeline.actions.filter((a) => a.characterId === charId);
    const markers: TimelineMarkerVM[] = [];
    for (const a of charActions) {
      const baseLabel = actionLabel(a, data, input);
      const isInvalid =
        a.type === 'damage' && (Boolean(a.deletedStep) || Boolean(a.deletedEffectTrack));
      if (a.type === 'damage') {
        for (const h of a.hits) {
          const hitRes = hitMap.get(`${a.id}::${h.id}`);
          const timeMs = hitRes?.hitAtMs ?? h.hitAtMs ?? a.startMs;
          markers.push({
            id: `${a.id}::${h.id}`,
            actionId: a.id,
            hitId: h.id,
            label: h.hitLabel ? `${baseLabel} · ${h.hitLabel}` : baseLabel,
            type: a.type,
            kind: plugin.tagLabels?.[a.kind] ?? a.kind,
            timeMs,
            unverified: unverifiedActions.has(a.id) || Boolean(a.uncertain?.includes('hitTiming')),
            invalidRef: isInvalid,
            hitResult: hitRes,
          });
        }
      } else {
        markers.push({
          id: a.id,
          actionId: a.id,
          label: baseLabel,
          type: a.type,
          kind: a.type === 'trigger' ? (plugin.tagLabels?.[a.kind] ?? a.kind) : '切人',
          timeMs: a.startMs,
          unverified: false,
          invalidRef: false,
        });
      }
    }
    tracks.push({
      id: `actions:${charId}`,
      kind: 'actions',
      label: `动作 · ${characterName(data, charId)}`,
      blocks: [],
      presenceBlocks: [],
      markers: markers.sort((a, b) => a.timeMs - b.timeMs),
    });
  }

  // 3. Buff tracks grouped by source
  const buffById = new Map(timeline.buffs.map((b) => [b.id, b]));
  const groups = new Map<string, { label: string; buffs: TimelineBuffWindow[] }>();
  for (const b of timeline.buffs) {
    const g = sourceGroupKey(b, data);
    const entry = groups.get(g.key) ?? { label: g.label, buffs: [] };
    entry.buffs.push(b);
    groups.set(g.key, entry);
  }

  const segsByBuff = new Map<string, TimelineBuffSegment[]>();
  for (const seg of result?.ok ? result.segments : []) {
    const list = segsByBuff.get(seg.buffId) ?? [];
    list.push(seg);
    segsByBuff.set(seg.buffId, list);
  }

  for (const [key, group] of groups) {
    const blocks: TimelineBlockVM[] = [];
    let hasStacking = false;
    let maxStacks = 1;
    for (const b of group.buffs) {
      if (b.stacking) {
        hasStacking = true;
        maxStacks = Math.max(maxStacks, b.stacking.maxStacks);
      }
      const segs = segsByBuff.get(b.id) ?? [];
      const isUnv = unverifiedBuffs.has(b.id) || (b.uncertain !== undefined && b.uncertain.length > 0);
      if (segs.length > 0) {
        for (const [idx, s] of segs.entries()) {
          blocks.push({
            id: `${b.id}-seg-${idx}`,
            buffId: b.id,
            label: b.label,
            startMs: s.startMs,
            endMs: s.endMs,
            stacks: s.stacks,
            endReason: s.endReason,
            clampedToCycleEnd: s.endReason === 'cycleEnd',
            unverified: isUnv,
            draggable: b.trigger.kind === 'window',
            triggerKind: b.trigger.kind,
          });
        }
      } else if (b.trigger.kind === 'window' && b.trigger.endMs > b.trigger.startMs) {
        // Show authored explicit window even when result is failed/pending so users can edit/drag it.
        const buff = buffById.get(b.id);
        blocks.push({
          id: `${b.id}-win`,
          buffId: b.id,
          label: b.label,
          startMs: b.trigger.startMs,
          endMs: Math.min(b.trigger.endMs, timeline.durationMs),
          stacks: buff?.stacking?.increment ?? 1,
          endReason: b.trigger.endMs > timeline.durationMs ? 'cycleEnd' : 'expire',
          clampedToCycleEnd: b.trigger.endMs > timeline.durationMs,
          unverified: isUnv,
          draggable: true,
          triggerKind: 'window',
        });
      }
    }
    tracks.push({
      id: `buffs:${key}`,
      kind: 'buffs',
      label: group.label,
      blocks: blocks.sort((a, b) => a.startMs - b.startMs),
      presenceBlocks: [],
      markers: [],
      hasStacking,
      maxStacks,
    });
  }

  return tracks;
}

export function buildTimelineTableRows(
  tracks: TimelineTrackVM[],
  invalidRefs: InvalidRefItem[],
): TimelineTableRowVM[] {
  const rows: TimelineTableRowVM[] = [];
  for (const t of tracks) {
    if (t.kind === 'presence') {
      for (const [i, p] of t.presenceBlocks.entries()) {
        rows.push({
          id: `p-${i}-${p.characterId}`,
          category: '在场角色',
          label: `${p.label} 在场`,
          startMs: p.startMs,
          endMs: p.endMs,
          unverified: false,
          invalidRef: false,
        });
      }
    } else if (t.kind === 'actions') {
      for (const m of t.markers) {
        rows.push({
          id: `m-${m.id}`,
          category: m.hitId ? '命中' : '动作',
          label: m.label,
          startMs: m.timeMs,
          endMs: m.timeMs,
          unverified: m.unverified,
          invalidRef: m.invalidRef,
          targetElementId: `tl-action-${m.actionId}`,
        });
      }
    } else {
      for (const b of t.blocks) {
        rows.push({
          id: `b-${b.id}`,
          category: 'Buff',
          label: b.label,
          startMs: b.startMs,
          endMs: b.endMs,
          stacks: b.stacks,
          endReason: END_REASON_LABEL[b.endReason] ?? b.endReason,
          unverified: b.unverified,
          invalidRef: false,
          targetElementId: `tl-buff-${b.buffId}`,
        });
      }
    }
  }
  for (const inv of invalidRefs) {
    rows.push({
      id: `inv-${inv.id}`,
      category: '失效引用',
      label: `${inv.ownerLabel} · ${inv.fieldLabel}（${inv.reason}）`,
      startMs: null,
      endMs: null,
      unverified: false,
      invalidRef: true,
      targetElementId: inv.targetElementId,
    });
  }
  return rows;
}

/* ---------- Warning Tones & Policy Copy (F52-F56) ---------- */

const INFO_WARNING_CODES = new Set([
  'timeline.off-field',
  'timeline.stack-capped',
  'timeline.stack-override',
]);

/** Visual display tone for timeline warnings; engine Issue.level remains 'warn'. */
export function timelineIssueTone(issue: Issue): 'bad' | 'warn' | 'info' {
  if (issue.level === 'error') return 'bad';
  return INFO_WARNING_CODES.has(issue.code) ? 'info' : 'warn';
}

export interface TimelinePolicyCopy {
  ref: 'F52' | 'F53' | 'F54' | 'F55' | 'F56';
  key:
    | 'timelineHitTiming'
    | 'timelineRefresh'
    | 'timelineDecay'
    | 'timelineSwitch'
    | 'timelineConsume';
  name: string;
  shortTip: string;
  detailTip: string;
  defaultValue: string;
  options: { value: string; label: string }[];
}

export const TIMELINE_POLICY_COPY: readonly TimelinePolicyCopy[] = [
  {
    ref: 'F52',
    key: 'timelineHitTiming',
    name: '命中时刻',
    shortTip: '未核实。未填写命中时刻时，计算器不会推断动作前摇或帧数。',
    detailTip:
      '未核实：技能的前摇和命中帧数尚未确认。默认会停止计算并要求补充；选择按动作开始时刻估算后，未填写的命中会在该动作开始时结算。这只是估算方式，不代表实际命中时刻。',
    defaultValue: 'error',
    options: [
      { value: 'error', label: '停止计算并提示补充（计算器默认）' },
      { value: 'actionStart', label: '按动作开始时刻估算' },
    ],
  },
  {
    ref: 'F53',
    key: 'timelineRefresh',
    name: '重复触发',
    shortTip: '未核实。重复触发的处理方式会改变 Buff 的生效时间。',
    detailTip:
      '未核实：Buff 再次触发时如何刷新，目前没有确认的通用规则。默认会停止计算并要求补充。你可以选择刷新并叠层、各自独立计时或生效期间忽略，所选方式仅用于本次估算。',
    defaultValue: 'error',
    options: [
      { value: 'error', label: '停止计算并提示补充（计算器默认）' },
      { value: 'refresh', label: '刷新并叠层' },
      { value: 'independent', label: '各自独立计时' },
      { value: 'ignore', label: '生效期间忽略' },
    ],
  },
  {
    ref: 'F54',
    key: 'timelineDecay',
    name: '叠层衰减',
    shortTip: '未核实。此设置只用于没有单独填写衰减方式的叠层 Buff。',
    detailTip:
      '未核实：叠层随时间如何减少尚未确认。默认会停止计算并要求补充。统一设置可选到期全部清除或每层单独计时；按间隔减少需要填写间隔和层数，只能在具体 Buff 中设置。',
    defaultValue: 'error',
    options: [
      { value: 'error', label: '停止计算并提示补充（计算器默认）' },
      { value: 'all', label: '到期全部清除' },
      { value: 'perStack', label: '每层单独计时' },
    ],
  },
  {
    ref: 'F55',
    key: 'timelineSwitch',
    name: '切人保留',
    shortTip: '未核实。默认保留 Buff，但这不代表游戏中切人后一定保留。',
    detailTip:
      '未核实：切换角色时是否移除 Buff 尚未确认。计算器默认保留，以免额外删除你设置的 Buff；也可以选择任何切人时移除。默认设置不保证伤害更低或更符合实际情况。',
    defaultValue: 'keep',
    options: [
      { value: 'keep', label: '切人时保留（计算器默认）' },
      { value: 'removeOnAnySwitch', label: '任何切人时移除' },
    ],
  },
  {
    ref: 'F56',
    key: 'timelineConsume',
    name: '消耗时机',
    shortTip: '未核实。默认在本次命中后消耗，本次命中仍享受该 Buff。',
    detailTip:
      '未核实：消耗发生在本次命中之前还是之后尚未确认。计算器默认先结算本次命中，再消耗 Buff；也可以选择先消耗再结算。默认设置只是起始假设，不保证结果更低。',
    defaultValue: 'afterHit',
    options: [
      { value: 'afterHit', label: '本次命中后消耗（计算器默认）' },
      { value: 'beforeHit', label: '本次命中前消耗' },
    ],
  },
];

export function policyOptionLabel(key: TimelinePolicyCopy['key'], value: string): string {
  const def = TIMELINE_POLICY_COPY.find((p) => p.key === key);
  const opt = def?.options.find((o) => o.value === value);
  return opt?.label ?? value;
}

/* ---------- Invalid References ---------- */

export type InvalidRefKind =
  | 'deletedStep'
  | 'deletedAction'
  | 'deletedHit'
  | 'deletedEffectTrack';

export interface InvalidRefItem {
  id: string;
  kind: InvalidRefKind;
  ownerType: 'action' | 'buff';
  ownerId: Id;
  ownerLabel: string;
  fieldLabel: string;
  formerId: string;
  reason: string;
  targetElementId: string;
  endOnIndex?: number;
  location: 'action.step' | 'action.effectTrack' | 'buff.target' | 'buff.trigger' | 'buff.endOn' | 'buff.consume';
}

export function collectInvalidRefs(timeline: TimelineSpec, input: CalcInput): InvalidRefItem[] {
  const items: InvalidRefItem[] = [];
  const stepCount = input.rotation.steps.length;
  const actionMap = new Map(timeline.actions.map((a) => [a.id, a]));
  const trackIds = new Set(timeline.buffs.filter((b) => b.target.kind === 'track').map((b) => b.id));

  for (const a of timeline.actions) {
    if (a.type === 'damage') {
      if (a.deletedStep) {
        items.push({
          id: `action-${a.id}-step`,
          kind: 'deletedStep',
          ownerType: 'action',
          ownerId: a.id,
          ownerLabel: `动作 ${a.id}`,
          fieldLabel: '对应轮换步骤',
          formerId: a.deletedStep.formerId,
          reason: `原轮换步骤（${a.deletedStep.formerId}）已被删除`,
          targetElementId: `tl-action-${a.id}-step`,
          location: 'action.step',
        });
      } else if (
        a.stepIndex !== undefined &&
        (a.stepIndex < 0 || a.stepIndex >= stepCount)
      ) {
        items.push({
          id: `action-${a.id}-step-dangling`,
          kind: 'deletedStep',
          ownerType: 'action',
          ownerId: a.id,
          ownerLabel: `动作 ${a.id}`,
          fieldLabel: '对应轮换步骤',
          formerId: a.stepActionId ?? String(a.stepIndex),
          reason: `找不到第 ${a.stepIndex + 1} 步（原动作 ${a.stepActionId ?? '未知'}）`,
          targetElementId: `tl-action-${a.id}-step`,
          location: 'action.step',
        });
      }
      if (a.deletedEffectTrack) {
        items.push({
          id: `action-${a.id}-track`,
          kind: 'deletedEffectTrack',
          ownerType: 'action',
          ownerId: a.id,
          ownerLabel: `动作 ${a.id}`,
          fieldLabel: '层数轨道',
          formerId: a.deletedEffectTrack.formerId,
          reason: `原层数轨道（${a.deletedEffectTrack.formerId}）已被删除`,
          targetElementId: `tl-action-${a.id}-track`,
          location: 'action.effectTrack',
        });
      } else if (a.effectStackTrackId && !trackIds.has(a.effectStackTrackId)) {
        items.push({
          id: `action-${a.id}-track-dangling`,
          kind: 'deletedEffectTrack',
          ownerType: 'action',
          ownerId: a.id,
          ownerLabel: `动作 ${a.id}`,
          fieldLabel: '层数轨道',
          formerId: a.effectStackTrackId,
          reason: `找不到层数轨道（${a.effectStackTrackId}）`,
          targetElementId: `tl-action-${a.id}-track`,
          location: 'action.effectTrack',
        });
      }
    }
  }

  const checkMatch = (
    b: TimelineBuffWindow,
    m: TimelineEventMatch,
    fieldLabel: string,
    location: 'buff.trigger' | 'buff.endOn' | 'buff.consume',
    targetElementId: string,
    endOnIndex?: number,
  ) => {
    if (m.deletedAction) {
      items.push({
        id: `buff-${b.id}-${location}-${endOnIndex ?? 0}-act`,
        kind: 'deletedAction',
        ownerType: 'buff',
        ownerId: b.id,
        ownerLabel: `Buff「${b.label}」`,
        fieldLabel,
        formerId: m.deletedAction.formerId,
        reason: `原限定动作（${m.deletedAction.formerId}）已被删除`,
        targetElementId,
        endOnIndex,
        location,
      });
    } else if (m.actionId && !actionMap.has(m.actionId)) {
      items.push({
        id: `buff-${b.id}-${location}-${endOnIndex ?? 0}-act-dangling`,
        kind: 'deletedAction',
        ownerType: 'buff',
        ownerId: b.id,
        ownerLabel: `Buff「${b.label}」`,
        fieldLabel,
        formerId: m.actionId,
        reason: `找不到限定动作（${m.actionId}）`,
        targetElementId,
        endOnIndex,
        location,
      });
    }
    if (m.deletedHit) {
      items.push({
        id: `buff-${b.id}-${location}-${endOnIndex ?? 0}-hit`,
        kind: 'deletedHit',
        ownerType: 'buff',
        ownerId: b.id,
        ownerLabel: `Buff「${b.label}」`,
        fieldLabel: `${fieldLabel} · 限定命中`,
        formerId: m.deletedHit.formerId,
        reason: `原限定命中（${m.deletedHit.formerId}）已被删除`,
        targetElementId,
        endOnIndex,
        location,
      });
    } else if (m.hitId && m.actionId) {
      const act = actionMap.get(m.actionId);
      const hasHit = act?.type === 'damage' && act.hits.some((h) => h.id === m.hitId);
      if (act && !hasHit) {
        items.push({
          id: `buff-${b.id}-${location}-${endOnIndex ?? 0}-hit-dangling`,
          kind: 'deletedHit',
          ownerType: 'buff',
          ownerId: b.id,
          ownerLabel: `Buff「${b.label}」`,
          fieldLabel: `${fieldLabel} · 限定命中`,
          formerId: m.hitId,
          reason: `找不到限定命中（${m.hitId}）`,
          targetElementId,
          endOnIndex,
          location,
        });
      }
    }
  };

  for (const b of timeline.buffs) {
    if (b.target.kind === 'existing' && b.target.deletedStep) {
      items.push({
        id: `buff-${b.id}-target-step`,
        kind: 'deletedStep',
        ownerType: 'buff',
        ownerId: b.id,
        ownerLabel: `Buff「${b.label}」`,
        fieldLabel: '修饰器所在步骤',
        formerId: b.target.deletedStep.formerId,
        reason: `原轮换步骤（${b.target.deletedStep.formerId}）已被删除`,
        targetElementId: `tl-buff-${b.id}-target-step`,
        location: 'buff.target',
      });
    }
    if (b.trigger.kind === 'event') {
      checkMatch(b, b.trigger.on, '触发条件', 'buff.trigger', `tl-buff-${b.id}-trigger-action`);
    }
    if (b.endOn) {
      for (const [idx, cond] of b.endOn.entries()) {
        if (cond.kind === 'event') {
          checkMatch(
            b,
            cond.on,
            `提前终止 #${idx + 1}`,
            'buff.endOn',
            `tl-buff-${b.id}-endOn-${idx}-action`,
            idx,
          );
        }
      }
    }
    if (b.consume) {
      checkMatch(b, b.consume.on, '命中消耗条件', 'buff.consume', `tl-buff-${b.id}-consume-action`);
    }
  }

  return items;
}

/* ---------- Dependency Analysis & Deletion / Remapping ---------- */

export interface TimelineDependency {
  id: string;
  label: string;
  reason: string;
}

function matchUsesAction(m: TimelineEventMatch, actionId: Id): boolean {
  return m.actionId === actionId;
}

function matchUsesHit(m: TimelineEventMatch, actionId: Id, hitId: Id): boolean {
  return m.actionId === actionId && m.hitId === hitId;
}

function buffUsesAction(b: TimelineBuffWindow, actionId: Id): boolean {
  if (b.trigger.kind === 'event' && matchUsesAction(b.trigger.on, actionId)) return true;
  if (b.endOn?.some((e) => e.kind === 'event' && matchUsesAction(e.on, actionId))) return true;
  if (b.consume && matchUsesAction(b.consume.on, actionId)) return true;
  return false;
}

function buffUsesHit(b: TimelineBuffWindow, actionId: Id, hitId: Id): boolean {
  if (b.trigger.kind === 'event' && matchUsesHit(b.trigger.on, actionId, hitId)) return true;
  if (b.endOn?.some((e) => e.kind === 'event' && matchUsesHit(e.on, actionId, hitId))) return true;
  if (b.consume && matchUsesHit(b.consume.on, actionId, hitId)) return true;
  return false;
}

/** Recursively compute all timeline entries that would be removed in a cascade delete. */
function collectCascadeClosure(
  timeline: TimelineSpec,
  seedActionIds: Set<Id>,
  seedBuffIds: Set<Id>,
): { actionIds: Set<Id>; buffIds: Set<Id> } {
  const actionIds = new Set(seedActionIds);
  const buffIds = new Set(seedBuffIds);
  let changed = true;
  while (changed) {
    changed = false;
    for (const b of timeline.buffs) {
      if (buffIds.has(b.id)) continue;
      for (const aId of actionIds) {
        if (buffUsesAction(b, aId)) {
          buffIds.add(b.id);
          changed = true;
          break;
        }
      }
    }
    for (const a of timeline.actions) {
      if (actionIds.has(a.id)) continue;
      if (a.type === 'damage' && a.effectStackTrackId && buffIds.has(a.effectStackTrackId)) {
        actionIds.add(a.id);
        changed = true;
      }
    }
  }
  return { actionIds, buffIds };
}

export function findStepDependencies(timeline: TimelineSpec, stepIndices: number[]): TimelineDependency[] {
  const idxSet = new Set(stepIndices);
  const seedActions = new Set<Id>();
  const seedBuffs = new Set<Id>();
  for (const a of timeline.actions) {
    if (a.type === 'damage' && a.stepIndex !== undefined && idxSet.has(a.stepIndex)) {
      seedActions.add(a.id);
    }
  }
  for (const b of timeline.buffs) {
    if (b.target.kind === 'existing' && b.target.stepIndex !== undefined && idxSet.has(b.target.stepIndex)) {
      seedBuffs.add(b.id);
    }
  }
  if (seedActions.size === 0 && seedBuffs.size === 0) return [];
  const { actionIds, buffIds } = collectCascadeClosure(timeline, seedActions, seedBuffs);
  const deps: TimelineDependency[] = [];
  for (const a of timeline.actions) {
    if (actionIds.has(a.id)) {
      deps.push({
        id: `action:${a.id}`,
        label: `时间轴动作 ${a.id}`,
        reason: seedActions.has(a.id) ? '引用了被删除的轮换步骤' : '依赖了将被联删的层数轨道',
      });
    }
  }
  for (const b of timeline.buffs) {
    if (buffIds.has(b.id)) {
      deps.push({
        id: `buff:${b.id}`,
        label: `Buff「${b.label}」`,
        reason: seedBuffs.has(b.id) ? '绑定了被删除步骤的临时修饰器' : '触发/终止/消耗条件引用了将被联删的动作',
      });
    }
  }
  return deps;
}

export function findActionDependencies(timeline: TimelineSpec, actionId: Id): TimelineDependency[] {
  const seedActions = new Set<Id>([actionId]);
  const { actionIds, buffIds } = collectCascadeClosure(timeline, seedActions, new Set());
  const deps: TimelineDependency[] = [];
  for (const b of timeline.buffs) {
    if (buffIds.has(b.id)) {
      deps.push({
        id: `buff:${b.id}`,
        label: `Buff「${b.label}」`,
        reason: '触发、提前终止或消耗条件引用了该动作',
      });
    }
  }
  for (const a of timeline.actions) {
    if (a.id !== actionId && actionIds.has(a.id)) {
      deps.push({
        id: `action:${a.id}`,
        label: `时间轴动作 ${a.id}`,
        reason: '读取了将被联删的层数轨道',
      });
    }
  }
  return deps;
}

export function findHitDependencies(timeline: TimelineSpec, actionId: Id, hitId: Id): TimelineDependency[] {
  const deps: TimelineDependency[] = [];
  for (const b of timeline.buffs) {
    if (buffUsesHit(b, actionId, hitId)) {
      deps.push({
        id: `buff:${b.id}`,
        label: `Buff「${b.label}」`,
        reason: `事件条件引用了命中 ${hitId}`,
      });
    }
  }
  return deps;
}

export function findTrackDependencies(timeline: TimelineSpec, trackBuffId: Id): TimelineDependency[] {
  const seedBuffs = new Set<Id>([trackBuffId]);
  const { actionIds, buffIds } = collectCascadeClosure(timeline, new Set(), seedBuffs);
  const deps: TimelineDependency[] = [];
  for (const a of timeline.actions) {
    if (actionIds.has(a.id)) {
      deps.push({
        id: `action:${a.id}`,
        label: `时间轴动作 ${a.id}`,
        reason: '读取了该层数轨道',
      });
    }
  }
  for (const b of timeline.buffs) {
    if (b.id !== trackBuffId && buffIds.has(b.id)) {
      deps.push({
        id: `buff:${b.id}`,
        label: `Buff「${b.label}」`,
        reason: '引用了将被联删的动作',
      });
    }
  }
  return deps;
}

function markMatchActionDeleted(m: TimelineEventMatch, actionId: Id): TimelineEventMatch {
  if (m.actionId !== actionId) return m;
  // Deleting an action clears actionId, hitId, AND any existing deletedHit!
  const next: TimelineEventMatch = { event: m.event, deletedAction: { formerId: actionId } };
  if (m.characterId !== undefined) next.characterId = m.characterId;
  if (m.actionKind !== undefined) next.actionKind = m.actionKind;
  return next;
}

function markMatchHitDeleted(m: TimelineEventMatch, actionId: Id, hitId: Id): TimelineEventMatch {
  if (m.actionId !== actionId || m.hitId !== hitId) return m;
  const next: TimelineEventMatch = {
    event: m.event,
    actionId: m.actionId,
    deletedHit: { formerId: hitId },
  };
  if (m.characterId !== undefined) next.characterId = m.characterId;
  if (m.actionKind !== undefined) next.actionKind = m.actionKind;
  return next;
}

function mapBuffMatches(
  b: TimelineBuffWindow,
  fn: (m: TimelineEventMatch) => TimelineEventMatch,
): TimelineBuffWindow {
  let trigger = b.trigger;
  if (trigger.kind === 'event') {
    const on = fn(trigger.on);
    if (on !== trigger.on) trigger = { ...trigger, on };
  }
  let endOn = b.endOn;
  if (endOn) {
    const nextEndOn = endOn.map((e) => (e.kind === 'event' ? { ...e, on: fn(e.on) } : e));
    endOn = nextEndOn;
  }
  let consume = b.consume;
  if (consume) {
    const on = fn(consume.on);
    if (on !== consume.on) consume = { ...consume, on };
  }
  return { ...b, trigger, ...(endOn ? { endOn } : {}), ...(consume ? { consume } : {}) };
}

/** Delete steps from rotation and mark referencing timeline actions/buffs with deletedStep. */
export function markStepsDeletedInTimeline(
  timeline: TimelineSpec,
  stepIndices: number[],
  formerIdsByIndex: Map<number, string>,
): TimelineSpec {
  const removed = new Set(stepIndices);
  const remapIndex = (idx: number): number => {
    let shift = 0;
    for (const r of removed) if (r < idx) shift += 1;
    return idx - shift;
  };
  const actions: TimelineAction[] = timeline.actions.map((a) => {
    if (a.type !== 'damage' || a.stepIndex === undefined) return a;
    if (removed.has(a.stepIndex)) {
      const next: TimelineDamageAction = { ...a };
      const formerId = a.stepActionId ?? formerIdsByIndex.get(a.stepIndex) ?? `step-${a.stepIndex + 1}`;
      delete next.stepIndex;
      delete next.stepActionId;
      next.deletedStep = { formerId };
      return next;
    }
    return { ...a, stepIndex: remapIndex(a.stepIndex) };
  });
  const buffs: TimelineBuffWindow[] = timeline.buffs.map((b) => {
    if (b.target.kind !== 'existing' || b.target.stepIndex === undefined) return b;
    if (removed.has(b.target.stepIndex)) {
      const formerId = formerIdsByIndex.get(b.target.stepIndex) ?? `step-${b.target.stepIndex + 1}`;
      const target = { ...b.target };
      delete target.stepIndex;
      target.deletedStep = { formerId };
      return { ...b, target };
    }
    return { ...b, target: { ...b.target, stepIndex: remapIndex(b.target.stepIndex) } };
  });
  return { ...timeline, actions, buffs };
}

/** Cascade-delete steps and all recursively dependent timeline actions and buffs. */
export function cascadeDeleteStepsInTimeline(
  timeline: TimelineSpec,
  stepIndices: number[],
): TimelineSpec {
  const removed = new Set(stepIndices);
  const seedActions = new Set<Id>();
  const seedBuffs = new Set<Id>();
  for (const a of timeline.actions) {
    if (a.type === 'damage' && a.stepIndex !== undefined && removed.has(a.stepIndex)) {
      seedActions.add(a.id);
    }
  }
  for (const b of timeline.buffs) {
    if (b.target.kind === 'existing' && b.target.stepIndex !== undefined && removed.has(b.target.stepIndex)) {
      seedBuffs.add(b.id);
    }
  }
  const { actionIds, buffIds } = collectCascadeClosure(timeline, seedActions, seedBuffs);
  const remapIndex = (idx: number): number => {
    let shift = 0;
    for (const r of removed) if (r < idx) shift += 1;
    return idx - shift;
  };
  const actions = timeline.actions
    .filter((a) => !actionIds.has(a.id))
    .map((a) =>
      a.type === 'damage' && a.stepIndex !== undefined ? { ...a, stepIndex: remapIndex(a.stepIndex) } : a,
    );
  const buffs = timeline.buffs
    .filter((b) => !buffIds.has(b.id))
    .map((b) =>
      b.target.kind === 'existing' && b.target.stepIndex !== undefined
        ? { ...b, target: { ...b.target, stepIndex: remapIndex(b.target.stepIndex) } }
        : b,
    );
  return { ...timeline, actions, buffs };
}

export function deleteActionKeepRefs(timeline: TimelineSpec, actionId: Id): TimelineSpec {
  return {
    ...timeline,
    actions: timeline.actions.filter((a) => a.id !== actionId),
    buffs: timeline.buffs.map((b) => mapBuffMatches(b, (m) => markMatchActionDeleted(m, actionId))),
  };
}

export function deleteActionCascade(timeline: TimelineSpec, actionId: Id): TimelineSpec {
  const { actionIds, buffIds } = collectCascadeClosure(timeline, new Set([actionId]), new Set());
  return {
    ...timeline,
    actions: timeline.actions.filter((a) => !actionIds.has(a.id)),
    buffs: timeline.buffs.filter((b) => !buffIds.has(b.id)),
  };
}

export function deleteHitKeepRefs(timeline: TimelineSpec, actionId: Id, hitId: Id): TimelineSpec {
  return {
    ...timeline,
    actions: timeline.actions.map((a) =>
      a.type === 'damage' && a.id === actionId
        ? { ...a, hits: a.hits.filter((h) => h.id !== hitId) }
        : a,
    ),
    buffs: timeline.buffs.map((b) => mapBuffMatches(b, (m) => markMatchHitDeleted(m, actionId, hitId))),
  };
}

export function deleteHitCascade(timeline: TimelineSpec, actionId: Id, hitId: Id): TimelineSpec {
  const seedBuffs = new Set<Id>(
    timeline.buffs.filter((b) => buffUsesHit(b, actionId, hitId)).map((b) => b.id),
  );
  const { actionIds, buffIds } = collectCascadeClosure(timeline, new Set(), seedBuffs);
  return {
    ...timeline,
    actions: timeline.actions
      .filter((a) => !actionIds.has(a.id))
      .map((a) =>
        a.type === 'damage' && a.id === actionId
          ? { ...a, hits: a.hits.filter((h) => h.id !== hitId) }
          : a,
      ),
    buffs: timeline.buffs.filter((b) => !buffIds.has(b.id)),
  };
}

export function deleteTrackKeepRefs(timeline: TimelineSpec, trackBuffId: Id): TimelineSpec {
  return {
    ...timeline,
    buffs: timeline.buffs.filter((b) => b.id !== trackBuffId),
    actions: timeline.actions.map((a) => {
      if (a.type !== 'damage' || a.effectStackTrackId !== trackBuffId) return a;
      const next: TimelineDamageAction = { ...a };
      delete next.effectStackTrackId;
      next.deletedEffectTrack = { formerId: trackBuffId };
      return next;
    }),
  };
}

export function deleteTrackCascade(timeline: TimelineSpec, trackBuffId: Id): TimelineSpec {
  const { actionIds, buffIds } = collectCascadeClosure(timeline, new Set(), new Set([trackBuffId]));
  return {
    ...timeline,
    actions: timeline.actions.filter((a) => !actionIds.has(a.id)),
    buffs: timeline.buffs.filter((b) => !buffIds.has(b.id)),
  };
}

/* ---------- Rotation Step Remapping (insert / move / duplicate) ---------- */

export function remapTimelineOnInsertStep(timeline: TimelineSpec, insertAt: number): TimelineSpec {
  const shift = (idx: number) => (idx >= insertAt ? idx + 1 : idx);
  return {
    ...timeline,
    actions: timeline.actions.map((a) =>
      a.type === 'damage' && a.stepIndex !== undefined ? { ...a, stepIndex: shift(a.stepIndex) } : a,
    ),
    buffs: timeline.buffs.map((b) =>
      b.target.kind === 'existing' && b.target.stepIndex !== undefined
        ? { ...b, target: { ...b.target, stepIndex: shift(b.target.stepIndex) } }
        : b,
    ),
  };
}

export function remapTimelineOnMoveStep(timeline: TimelineSpec, from: number, to: number): TimelineSpec {
  if (from === to) return timeline;
  const remap = (idx: number) => {
    if (idx === from) return to;
    if (from < to && idx > from && idx <= to) return idx - 1;
    if (to < from && idx >= to && idx < from) return idx + 1;
    return idx;
  };
  return {
    ...timeline,
    actions: timeline.actions.map((a) =>
      a.type === 'damage' && a.stepIndex !== undefined ? { ...a, stepIndex: remap(a.stepIndex) } : a,
    ),
    buffs: timeline.buffs.map((b) =>
      b.target.kind === 'existing' && b.target.stepIndex !== undefined
        ? { ...b, target: { ...b.target, stepIndex: remap(b.target.stepIndex) } }
        : b,
    ),
  };
}

export function remapTimelineOnDuplicateSteps(timeline: TimelineSpec, indices: number[]): TimelineSpec {
  const dupSet = new Set(indices);
  const remap = (idx: number) => {
    let shift = 0;
    for (const d of dupSet) if (d < idx) shift += 1;
    return idx + shift;
  };
  return {
    ...timeline,
    actions: timeline.actions.map((a) =>
      a.type === 'damage' && a.stepIndex !== undefined ? { ...a, stepIndex: remap(a.stepIndex) } : a,
    ),
    buffs: timeline.buffs.map((b) =>
      b.target.kind === 'existing' && b.target.stepIndex !== undefined
        ? { ...b, target: { ...b.target, stepIndex: remap(b.target.stepIndex) } }
        : b,
    ),
  };
}

/**
 * Shared boundary calculation for explicit [startMs, endMs) window drag and
 * keyboard arrow nudging. Always starts from the authored trigger window,
 * keeps 0 <= startMs < endMs <= durationMs, preserves original duration on
 * move, and returns null when displacement produces no change.
 */
export function clampWindowDrag(
  origStart: Ms,
  origEnd: Ms,
  deltaMs: number,
  dragMode: 'move' | 'resize',
  durationMs: Ms,
): { startMs: Ms; endMs: Ms } | null {
  if (deltaMs === 0) return null;
  const maxEnd = Math.max(1, durationMs);
  if (dragMode === 'move') {
    const origSpan = Math.max(1, origEnd - origStart);
    const span = Math.min(origSpan, maxEnd);
    const maxStart = Math.max(0, maxEnd - span);
    const nextStart = Math.max(0, Math.min(maxStart, origStart + deltaMs));
    const nextEnd = nextStart + span;
    if (nextStart === origStart && nextEnd === origEnd) return null;
    return { startMs: nextStart, endMs: nextEnd };
  }
  const nextStart = Math.max(0, Math.min(origStart, maxEnd - 1));
  const nextEnd = Math.max(nextStart + 1, Math.min(maxEnd, origEnd + deltaMs));
  if (nextStart === origStart && nextEnd === origEnd) return null;
  return { startMs: nextStart, endMs: nextEnd };
}
