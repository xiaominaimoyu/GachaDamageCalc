// Optional modifier gates beyond tags: panel thresholds, party composition and
// character form. The engine only reads a snapshot; it never recomputes a panel.

import type { Condition } from '../schema/types';

export interface ConditionCtx {
  /** Panel values keyed by stat key, e.g. critRate as a decimal. */
  panel: Record<string, number>;
  party: { characterId: string; element: string }[];
  mode?: string;
  /**
   * Effective stack count by modifier id. A modifier with no `stacks` field
   * counts as 1, matching `stackCount`. An id that is absent counts as 0.
   */
  stacks?: Record<string, number>;
}

function stackOf(stacks: Record<string, number> | undefined, id: string): number {
  if (!stacks || !Object.hasOwn(stacks, id)) return 0;
  const n = stacks[id];
  return typeof n === 'number' && Number.isFinite(n) ? n : 0;
}

export function matchCondition(c: Condition, ctx: ConditionCtx): boolean {
  switch (c.kind) {
    case 'statAtLeast':
      return (ctx.panel[c.stat] ?? 0) >= c.value;
    case 'partyAttributeAtLeast':
      return ctx.party.filter((p) => p.element === c.attribute).length >= c.count;
    case 'partyHas':
      return ctx.party.some((p) => p.characterId === c.characterId);
    case 'mode':
      return ctx.mode === c.mode;
    case 'stacksAtLeast':
      return stackOf(ctx.stacks, c.modifierId) >= c.count;
  }
}

export function matchConditions(cond: Condition | Condition[] | undefined, ctx: ConditionCtx): boolean {
  if (cond === undefined) return true;
  const list = Array.isArray(cond) ? cond : [cond];
  return list.every((c) => matchCondition(c, ctx));
}

/** Why the first failing condition failed, for the inactive-modifier list. */
export function conditionReason(cond: Condition | Condition[], ctx: ConditionCtx): string {
  const list = Array.isArray(cond) ? cond : [cond];
  for (const c of list) {
    if (matchCondition(c, ctx)) continue;
    switch (c.kind) {
      case 'statAtLeast':
        return `面板 ${c.stat} ${(ctx.panel[c.stat] ?? 0).toFixed(4)} < ${c.value}`;
      case 'partyAttributeAtLeast':
        return `队伍 ${c.attribute} 角色数 ${ctx.party.filter((p) => p.element === c.attribute).length} < ${c.count}`;
      case 'partyHas':
        return `队伍缺少 ${c.characterId}`;
      case 'mode':
        return `模态不为 ${c.mode}`;
      case 'stacksAtLeast':
        return `层数 ${c.modifierId} ${stackOf(ctx.stacks, c.modifierId)} < ${c.count}`;
    }
  }
  return '条件未满足';
}