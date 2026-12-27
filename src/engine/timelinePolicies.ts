// Timeline policy switches (F52-F56) and truth-table resolver.
// Defaults live in this single table. Only parsed when timeline mode is enabled.

import type { PolicyValue } from '../schema/types';

export type TimelineHitTimingPolicy = 'error' | 'actionStart';
export type TimelineRefreshPolicy = 'error' | 'refresh' | 'independent' | 'ignore';
export type TimelineDecayPolicy = 'error' | 'all' | 'perStack';
export type TimelineSwitchPolicy = 'keep' | 'removeOnAnySwitch';
export type TimelineConsumePolicy = 'afterHit' | 'beforeHit';

export interface TimelinePolicyDef<T extends string = string> {
  readonly ref: 'F52' | 'F53' | 'F54' | 'F55' | 'F56';
  readonly key:
    | 'timelineHitTiming'
    | 'timelineRefresh'
    | 'timelineDecay'
    | 'timelineSwitch'
    | 'timelineConsume';
  readonly label: string;
  readonly options: readonly T[];
  readonly default: T;
  readonly message: string;
}

// UNVERIFIED:F52 -- unrecorded hit timing frames; default refuses to guess until explicit time or policy is chosen.
export const POLICY_TIMELINE_HIT_TIMING: TimelinePolicyDef<TimelineHitTimingPolicy> = {
  ref: 'F52',
  key: 'timelineHitTiming',
  label: '未填写命中时刻的结算规则',
  options: ['error', 'actionStart'],
  default: 'error',
  message: '命中时刻规则未经核实，按所选策略或显式标记值估算',
};

// UNVERIFIED:F53 -- unrecorded buff refresh rule on re-trigger; default refuses to guess.
export const POLICY_TIMELINE_REFRESH: TimelinePolicyDef<TimelineRefreshPolicy> = {
  ref: 'F53',
  key: 'timelineRefresh',
  label: '未填写 Buff 重复触发时的刷新规则',
  options: ['error', 'refresh', 'independent', 'ignore'],
  default: 'error',
  message: 'Buff 刷新规则未经核实，按所选策略或显式标记值估算',
};

// UNVERIFIED:F54 -- unrecorded stack decay rule for stacking buffs; default refuses to guess.
export const POLICY_TIMELINE_DECAY: TimelinePolicyDef<TimelineDecayPolicy> = {
  ref: 'F54',
  key: 'timelineDecay',
  label: '未填写叠层 Buff 的衰减规则',
  options: ['error', 'all', 'perStack'],
  default: 'error',
  message: '叠层衰减规则未经核实，按所选策略或显式标记值估算',
};

// UNVERIFIED:F55 -- unrecorded buff persistence across character switches; defaults to keeping buffs.
export const POLICY_TIMELINE_SWITCH: TimelinePolicyDef<TimelineSwitchPolicy> = {
  ref: 'F55',
  key: 'timelineSwitch',
  label: '未填写切人时 Buff 是否保留',
  options: ['keep', 'removeOnAnySwitch'],
  default: 'keep',
  message: '切人保留规则未经核实，按所选策略或显式标记值估算',
};

// UNVERIFIED:F56 -- unrecorded consume timing relative to triggering hit; defaults to afterHit.
export const POLICY_TIMELINE_CONSUME: TimelinePolicyDef<TimelineConsumePolicy> = {
  ref: 'F56',
  key: 'timelineConsume',
  label: '未填写消耗型 Buff 与命中的先后顺序',
  options: ['afterHit', 'beforeHit'],
  default: 'afterHit',
  message: '消耗时机规则未经核实，按所选策略或显式标记值估算',
};

export const TIMELINE_POLICIES: readonly TimelinePolicyDef[] = [
  POLICY_TIMELINE_HIT_TIMING,
  POLICY_TIMELINE_REFRESH,
  POLICY_TIMELINE_DECAY,
  POLICY_TIMELINE_SWITCH,
  POLICY_TIMELINE_CONSUME,
];

export interface PolicyResolution<T extends string> {
  value: T | undefined;
  reportedValue: string;
  source: 'explicit' | 'policy';
  reportUnverified: boolean;
  unresolved: boolean;
  policyInvalid: boolean;
  rawInvalidValue?: PolicyValue;
}

/**
 * Resolve a single timeline policy field against the explicit value, `uncertain` flag,
 * and `input.policies` according to the §5.3 truth table.
 */
export function resolveTimelinePolicy<T extends string, E extends string = T>(
  def: TimelinePolicyDef<T>,
  explicitValue: E | undefined,
  isUncertain: boolean,
  policies?: Record<string, PolicyValue>,
): PolicyResolution<E | T> {
  if (explicitValue !== undefined) {
    return {
      value: explicitValue,
      reportedValue: explicitValue,
      source: 'explicit',
      reportUnverified: isUncertain,
      unresolved: false,
      policyInvalid: false,
    };
  }

  const raw = policies?.[def.key];
  let resolved: T;
  let policyInvalid = false;
  let rawInvalidValue: PolicyValue | undefined;

  if (raw === undefined) {
    resolved = def.default;
  } else if (typeof raw === 'string' && (def.options as readonly string[]).includes(raw)) {
    resolved = raw as T;
  } else {
    resolved = def.default;
    policyInvalid = true;
    rawInvalidValue = raw;
  }

  const unresolved = resolved === 'error';
  return {
    value: unresolved ? undefined : resolved,
    reportedValue: resolved,
    source: 'policy',
    reportUnverified: true,
    unresolved,
    policyInvalid,
    rawInvalidValue,
  };
}
