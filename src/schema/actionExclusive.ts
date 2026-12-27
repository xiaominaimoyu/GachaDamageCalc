// Shared action exclusivity check: each action must specify exactly one of
// `skillId` or `effectId`, and `stacks` is only valid alongside `effectId`.

export interface ActionExclusiveIssue {
  path: 'skillId' | 'effectId' | 'stacks';
  message: string;
}

export interface ActionExclusiveLike {
  skillId?: unknown;
  effectId?: unknown;
  stacks?: unknown;
}

/** Pure check for a single action object. Never mutates the input. */
export function checkActionExclusive(action: ActionExclusiveLike): ActionExclusiveIssue[] {
  const issues: ActionExclusiveIssue[] = [];
  const hasSkill = action.skillId !== undefined;
  const hasEffect = action.effectId !== undefined;
  const hasStacks = action.stacks !== undefined;

  if (!hasEffect && !hasSkill) {
    issues.push({
      path: 'skillId',
      message: '动作必须指定 skillId 或 effectId 其中之一，当前两者都缺少',
    });
  } else if (hasEffect && hasSkill) {
    issues.push({
      path: 'effectId',
      message: '同一动作不能同时指定 skillId 和 effectId，请只保留其中一个',
    });
  }

  if (hasStacks && !hasEffect) {
    issues.push({
      path: 'stacks',
      message: hasSkill
        ? 'stacks 只能与 effectId 一起使用，不能与 skillId 一起使用；请删除 stacks 或改用 effectId'
        : 'stacks 只能与 effectId 一起使用，请指定 effectId 或删除 stacks',
    });
  }

  return issues;
}

export interface RawActionConflict {
  stepIndex: number;
  field: 'skillId' | 'effectId' | 'stacks';
  message: string;
}

/**
 * Read-only scan of raw untrusted `input.rotation.steps` for action exclusivity conflicts.
 * Used when schema parsing fails on another field (e.g. timeline) before zod's action
 * refinement runs, so action conflicts keep higher import priority.
 */
export function findRawActionConflict(rawInput: unknown): RawActionConflict | undefined {
  if (rawInput === null || typeof rawInput !== 'object' || Array.isArray(rawInput)) return undefined;
  const rotation = (rawInput as Record<string, unknown>).rotation;
  if (rotation === null || typeof rotation !== 'object' || Array.isArray(rotation)) return undefined;
  const steps = (rotation as Record<string, unknown>).steps;
  if (!Array.isArray(steps)) return undefined;

  for (let i = 0; i < steps.length; i++) {
    const step = steps[i];
    if (step === null || typeof step !== 'object' || Array.isArray(step)) continue;
    const action = (step as Record<string, unknown>).action;
    if (action === null || typeof action !== 'object' || Array.isArray(action)) continue;
    const issues = checkActionExclusive(action as ActionExclusiveLike);
    if (issues.length > 0) {
      const first = issues[0]!;
      return { stepIndex: i, field: first.path, message: first.message };
    }
  }
  return undefined;
}
