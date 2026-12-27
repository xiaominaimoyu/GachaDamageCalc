// Timeline input types and engineering limits (schema layer, game-agnostic).

import type { Id, Modifier, SourceRef } from './types';

/** Non-negative integer milliseconds. */
export type Ms = number;

export const TIMELINE_MAX_DURATION_MS = 3_600_000;
export const TIMELINE_MAX_ACTIONS = 400;
export const TIMELINE_MAX_BUFFS = 200;
export const TIMELINE_MAX_HITS_PER_ACTION = 64;
export const TIMELINE_MAX_TOTAL_HITS = 800;
export const TIMELINE_MAX_AT_TIMES = 400;
export const TIMELINE_MAX_END_ON = 16;
export const TIMELINE_MAX_STACK = 99;
export const TIMELINE_MAX_STEP_INDEX = 199;
export const TIMELINE_MAX_OCCURRENCE = 99_999;

export const TIMELINE_MAX_EVENTS = 50_000;
export const TIMELINE_MAX_STATES = 10_000;
export const TIMELINE_MAX_ACTIVE_ENTRIES = 100_000;
export const TIMELINE_MAX_TRACE = 50_000;
export const TIMELINE_MAX_SEGMENTS = 50_000;
export const TIMELINE_MAX_PRESENCE = 401;
export const TIMELINE_MAX_ISSUES = 2_000;
export const TIMELINE_MAX_WARNINGS = 2_000;
export const TIMELINE_MAX_UNVERIFIED_DETAILS = 1_200;
export const TIMELINE_MAX_RESULT_BYTES = 32 * 1024 * 1024;
export const TIMELINE_MAX_PROJECTED_CUSTOM_MODIFIERS = 400;

export type TimelineActionKind =
  | 'basic'
  | 'heavy'
  | 'skill'
  | 'liberation'
  | 'intro'
  | 'outro'
  | 'echo'
  | 'effect'
  | 'custom';

export type TimelineAssumption =
  | 'hitTiming'
  | 'refresh'
  | 'decay'
  | 'switch'
  | 'consume';

/** Persisted invalidated reference marker. `formerId` is for display only; the engine never rebinds by it. */
export interface TimelineDeletedRef {
  formerId: string;
}

export interface TimelineHit {
  id: Id;
  hitAtMs?: Ms;
  hitLabel?: string;
}

export interface TimelineDamageAction {
  id: Id;
  type: 'damage';
  kind: Exclude<TimelineActionKind, 'custom'>;
  characterId: Id;
  startMs: Ms;
  endMs: Ms;
  stepIndex?: number;
  stepActionId?: Id;
  deletedStep?: TimelineDeletedRef;
  occurrence: number;
  hits: TimelineHit[];
  effectStackTrackId?: Id;
  deletedEffectTrack?: TimelineDeletedRef;
  uncertain?: 'hitTiming'[];
}

export interface TimelineTriggerAction {
  id: Id;
  type: 'trigger';
  kind: TimelineActionKind;
  characterId: Id;
  startMs: Ms;
  endMs: Ms;
}

export interface TimelineSwitchAction {
  id: Id;
  type: 'switch';
  characterId: Id;
  startMs: Ms;
  endMs: Ms;
}

export type TimelineAction =
  | TimelineDamageAction
  | TimelineTriggerAction
  | TimelineSwitchAction;

export type TimelineSource =
  | { kind: 'character'; characterId: Id }
  | { kind: 'weapon'; characterId: Id; weaponId: Id }
  | { kind: 'echo'; characterId: Id; echoIndex: number }
  | { kind: 'set'; characterId: Id; setId: Id }
  | { kind: 'teammate'; characterId: Id }
  | { kind: 'enemy' }
  | { kind: 'manual' };

export interface TimelineEventMatch {
  event: 'start' | 'hit' | 'end' | 'switch';
  actionId?: Id;
  characterId?: Id;
  actionKind?: TimelineActionKind;
  hitId?: Id;
  deletedAction?: TimelineDeletedRef;
  deletedHit?: TimelineDeletedRef;
}

export type TimelineTrigger =
  | { kind: 'window'; startMs: Ms; endMs: Ms }
  | { kind: 'at'; timesMs: Ms[]; durationMs: Ms }
  | { kind: 'event'; on: TimelineEventMatch; delayMs?: Ms; durationMs: Ms };

export type TimelineBuffTarget =
  | {
      kind: 'existing';
      modifierId: Id;
      stepIndex?: number;
      deletedStep?: TimelineDeletedRef;
      toggleMode?: 'require' | 'override';
    }
  | { kind: 'manual'; modifier: Modifier; toggleMode?: 'require' | 'override' }
  | { kind: 'track' };

export type TimelineDecay =
  | { kind: 'all' }
  | { kind: 'perStack' }
  | { kind: 'interval'; intervalMs: Ms; amount: number };

export type TimelineEndCondition =
  | { kind: 'at'; atMs: Ms }
  | { kind: 'event'; on: TimelineEventMatch };

export interface TimelineConsume {
  on: TimelineEventMatch;
  amount: number | 'all';
  timing?: 'afterHit' | 'beforeHit';
}

export interface TimelineSwitchRule {
  mode: 'keep' | 'removeOnLeave' | 'removeOnAnySwitch';
  characterId?: Id;
}

export interface TimelineBuffWindow {
  id: Id;
  label: string;
  source: TimelineSource;
  target: TimelineBuffTarget;
  trigger: TimelineTrigger;
  refresh?: 'refresh' | 'independent' | 'ignore';
  stacking?: { maxStacks: number; increment: number };
  decay?: TimelineDecay;
  endOn?: TimelineEndCondition[];
  switchRule?: TimelineSwitchRule;
  consume?: TimelineConsume;
  sources?: SourceRef[];
  uncertain?: Exclude<TimelineAssumption, 'hitTiming'>[];
}

export interface TimelineSpec {
  version: 1;
  enabled: boolean;
  durationMs: Ms;
  initialActiveId?: Id;
  actions: TimelineAction[];
  buffs: TimelineBuffWindow[];
}
