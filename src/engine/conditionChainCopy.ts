// User-visible wording of the condition-iteration warnings (copy by Muse, FG-01,
// 2026-12-03, with the two wording adjustments noted in docs/decisions.md).
// Every string of these two warnings lives in this file, so a wording change
// touches only this file. Codes are not copy: callers and tests match on them.
//
// chainIds / cycleIds list the modifiers involved, in order of first change;
// they are not a traced path from source to end. Real path tracing is left to v0.2.

import { CONDITION_MAX_PASSES } from './conditionChain';

export const ALERT_CODES = {
  conditionDepth: 'engine.condition-depth',
  conditionCycle: 'engine.condition-cycle',
} as const;

export const ALERT_TITLES = {
  conditionDepth: '依赖链过深',
  conditionCycle: '循环不收敛',
} as const;

export function formatConditionDepthWarning(p: {
  step: number;
  depth: number;
  maxPasses?: number;
  chainIds: readonly string[];
  /** When true, `depth` is only a lower bound and the wording says 至少 N 层. */
  exceededLimit?: boolean;
}): { level: 'warn'; code: string; message: string } {
  const maxPasses = p.maxPasses ?? CONDITION_MAX_PASSES;
  const depthText = p.exceededLimit ? `至少 ${p.depth} 层` : `深度 ${p.depth}`;
  return {
    level: 'warn',
    code: ALERT_CODES.conditionDepth,
    message: `第 ${p.step} 步的条件依赖链过深（${depthText}，最多迭代 ${maxPasses} 遍）。已按最后一遍面板计算，链后段可能尚未稳定。涉及的修饰器：${p.chainIds.join(' → ')}。请缩短这条依赖，或核对这些修饰器是否都该生效。`,
  };
}

export function formatConditionCycleWarning(p: {
  step: number;
  maxPasses?: number;
  cycleIds: readonly string[];
}): { level: 'warn'; code: string; message: string } {
  const maxPasses = p.maxPasses ?? CONDITION_MAX_PASSES;
  return {
    level: 'warn',
    code: ALERT_CODES.conditionCycle,
    message: `第 ${p.step} 步的条件互相引用，迭代 ${maxPasses} 遍仍未稳定。已按最后一遍面板计算，相关修饰器的生效状态可能停在某一次切换。循环：${p.cycleIds.join(' → ')}。请拆开互为条件的引用。`,
  };
}
