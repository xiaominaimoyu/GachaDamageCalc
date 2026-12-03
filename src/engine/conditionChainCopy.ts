// Placeholder wording for the condition-iteration warnings. Every user-visible string of
// FG-01 lives in this file so the final copy can replace it in one place. Each string
// starts with its TODO_COPY_* marker so a leftover placeholder is easy to grep for.
// The structured fields (code, chain id, depth) are not copy and must stay as they are.

import type { ConditionChainDiagnosis } from './conditionChain';

/** Warning codes. Not copy: callers and tests match on these. */
export const COND_CHAIN_TOO_DEEP_CODE = 'engine.condition-chain-depth';
export const COND_CYCLE_CODE = 'engine.condition-cycle';

const DEPTH_LIMIT_NOTE = '（超过诊断上限，实际深度更大）';

// TODO_COPY_COND_CHAIN_TOO_DEEP: placeholder, final wording pending (Muse).
export const TODO_COPY_COND_CHAIN_TOO_DEEP = (d: ConditionChainDiagnosis): string =>
  `[TODO_COPY_COND_CHAIN_TOO_DEEP] 条件依赖链过深，链路 ${d.chainId}，深度 ${d.depth}${
    d.exceededLimit ? DEPTH_LIMIT_NOTE : ''
  }；${d.truncated ? TODO_COPY_COND_CHAIN_TRUNCATED : TODO_COPY_COND_CHAIN_EXACT}`;

// TODO_COPY_COND_CHAIN_TRUNCATED: placeholder.
export const TODO_COPY_COND_CHAIN_TRUNCATED =
  '[TODO_COPY_COND_CHAIN_TRUNCATED] 只迭代了三遍，结果与稳定结果不一致，按第三遍面板计算';

// TODO_COPY_COND_CHAIN_EXACT: placeholder.
export const TODO_COPY_COND_CHAIN_EXACT =
  '[TODO_COPY_COND_CHAIN_EXACT] 第三遍结果与稳定结果一致，数值不受影响';

// TODO_COPY_COND_CYCLE: placeholder, final wording pending (Muse).
export const TODO_COPY_COND_CYCLE = (d: ConditionChainDiagnosis): string =>
  `[TODO_COPY_COND_CYCLE] 条件与面板循环不收敛，链路 ${d.chainId}，循环周期 ${d.period}，按第三遍面板计算`;
