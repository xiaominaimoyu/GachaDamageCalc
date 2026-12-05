// Document state: one CalcInput with undo/redo history. View state lives elsewhere.

import type { CalcInput, PartyMember, RotationStep } from '../schema/types';

export interface DocState {
  past: CalcInput[];
  present: CalcInput;
  future: CalcInput[];
  lastTag: string | null;
}

export type DocAction =
  | { type: 'edit'; tag: string; produce: (input: CalcInput) => CalcInput }
  | { type: 'undo' }
  | { type: 'redo' };

const HISTORY_LIMIT = 60;

export function docReducer(state: DocState, action: DocAction): DocState {
  switch (action.type) {
    case 'edit': {
      const next = action.produce(state.present);
      if (next === state.present) return state;
      // Repeated edits with the same tag (a slider drag) collapse into one undo step.
      const coalesce = state.lastTag === action.tag;
      const past = coalesce ? state.past : [...state.past, state.present].slice(-HISTORY_LIMIT);
      return { past, present: next, future: [], lastTag: action.tag };
    }
    case 'undo': {
      const previous = state.past[state.past.length - 1];
      if (previous === undefined) return state;
      return {
        past: state.past.slice(0, -1),
        present: previous,
        future: [state.present, ...state.future].slice(0, HISTORY_LIMIT),
        lastTag: null,
      };
    }
    case 'redo': {
      const next = state.future[0];
      if (next === undefined) return state;
      return {
        past: [...state.past, state.present].slice(-HISTORY_LIMIT),
        present: next,
        future: state.future.slice(1),
        lastTag: null,
      };
    }
  }
}

/* ---------- immutable helpers ---------- */

export function withStep(input: CalcInput, index: number, patch: Partial<RotationStep>): CalcInput {
  const steps = input.rotation.steps.map((s, i) => (i === index ? { ...s, ...patch } : s));
  return { ...input, rotation: { ...input.rotation, steps } };
}

export function withStepAction(
  input: CalcInput,
  index: number,
  patch: Partial<RotationStep['action']>,
): CalcInput {
  const steps = input.rotation.steps.map((s, i) =>
    i === index ? { ...s, action: { ...s.action, ...patch } } : s,
  );
  return { ...input, rotation: { ...input.rotation, steps } };
}

export function toggleOnStep(input: CalcInput, index: number, toggleId: string): CalcInput {
  const step = input.rotation.steps[index];
  if (!step) return input;
  const on = step.toggles.includes(toggleId);
  const toggles = on ? step.toggles.filter((t) => t !== toggleId) : [...step.toggles, toggleId];
  return withStep(input, index, { toggles });
}

export function setManyToggles(input: CalcInput, indices: number[], toggleId: string, on: boolean): CalcInput {
  const steps = input.rotation.steps.map((s, i) => {
    if (!indices.includes(i)) return s;
    const has = s.toggles.includes(toggleId);
    if (has === on) return s;
    return { ...s, toggles: on ? [...s.toggles, toggleId] : s.toggles.filter((t) => t !== toggleId) };
  });
  return { ...input, rotation: { ...input.rotation, steps } };
}

export function setPolicy(input: CalcInput, key: string, value: string | number | boolean): CalcInput {
  return { ...input, policies: { ...(input.policies ?? {}), [key]: value } };
}

/** Remove one policy key (an empty optional input is an absent key, not a zero). */
export function unsetPolicy(input: CalcInput, key: string): CalcInput {
  if (input.policies === undefined || !Object.hasOwn(input.policies, key)) return input;
  const policies = { ...input.policies };
  delete policies[key];
  return { ...input, policies };
}

export function setStack(input: CalcInput, modifierId: string, count: number): CalcInput {
  return setPolicy(input, `stacks:${modifierId}`, count);
}

export function moveStep(input: CalcInput, from: number, to: number): CalcInput {
  const steps = [...input.rotation.steps];
  const item = steps[from];
  if (item === undefined || from === to || to < 0 || to >= steps.length) return input;
  steps.splice(from, 1);
  steps.splice(to, 0, item);
  return { ...input, rotation: { ...input.rotation, steps } };
}

export function removeSteps(input: CalcInput, indices: number[]): CalcInput {
  const drop = new Set(indices);
  const steps = input.rotation.steps.filter((_, i) => !drop.has(i));
  return { ...input, rotation: { ...input.rotation, steps } };
}

export function insertStep(input: CalcInput, index: number, step: RotationStep): CalcInput {
  const steps = [...input.rotation.steps];
  steps.splice(clampIndex(index, steps.length), 0, step);
  return { ...input, rotation: { ...input.rotation, steps } };
}

function clampIndex(i: number, len: number): number {
  return Math.min(Math.max(i, 0), len);
}

export function duplicateSteps(input: CalcInput, indices: number[]): CalcInput {
  const steps: RotationStep[] = [];
  for (const [i, s] of input.rotation.steps.entries()) {
    steps.push(s);
    if (indices.includes(i)) steps.push({ ...s, action: { ...s.action, id: `${s.action.id}-copy-${i}` } });
  }
  return { ...input, rotation: { ...input.rotation, steps } };
}

export function withMember(input: CalcInput, which: 'main' | number, patch: Partial<PartyMember>): CalcInput {
  if (which === 'main') return { ...input, main: { ...input.main, ...patch } };
  const teammates = input.teammates.map((t, i) => (i === which ? { ...t, ...patch } : t));
  return { ...input, teammates };
}

export function withEnemy(input: CalcInput, patch: Partial<CalcInput['enemy']>): CalcInput {
  return { ...input, enemy: { ...input.enemy, ...patch } };
}

/** Set or clear the enemy tier. Clearing removes the key, it never stores `undefined`. */
export function withEnemyTier(input: CalcInput, tier: number | undefined): CalcInput {
  if (tier === undefined) {
    if (input.enemy.tier === undefined) return input;
    const enemy = { ...input.enemy };
    delete enemy.tier;
    return { ...input, enemy };
  }
  return withEnemy(input, { tier });
}

export function withEnemyRes(input: CalcInput, element: string, value: number): CalcInput {
  return withEnemy(input, { res: { ...input.enemy.res, [element]: value } });
}

/** Swap the main attacker with a teammate, keeping the party intact. */
export function promoteTeammate(input: CalcInput, teammateIndex: number): CalcInput {
  const mate = input.teammates[teammateIndex];
  if (!mate) return input;
  const teammates = input.teammates.filter((_, i) => i !== teammateIndex);
  return { ...input, main: mate, teammates: [...teammates, input.main].slice(0, 2) };
}