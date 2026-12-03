// Diagnosis for the condition/panel iteration in `evaluate`. The iteration is capped at
// CONDITION_MAX_PASSES passes. When it has not shown a stable state by then, the cause is
// either a chain of conditions that needs more passes ("chain": a stable state exists
// further on) or a loop that never settles ("cycle"). This module only classifies; it
// never changes which modifiers apply, so the numbers stay those of the last pass.

/** Condition/panel passes per step. Changing it changes numbers; it is not a tuning knob. */
export const CONDITION_MAX_PASSES = 3;

/** A chain warns from this depth on. Depth counts dependency edges, see `ConditionChainDiagnosis`. */
export const CONDITION_DEPTH_WARN_AT = 3;

/** An active set, as ascending indices into the candidate list. */
export type ActiveState = readonly number[];

export interface ConditionChainDiagnosis {
  kind: 'chain' | 'cycle';
  /**
   * chain: depth in dependency edges. The first change of the active set (the modifiers whose
   * own condition fails on the seed panel) is the root, not an edge, so A -> B -> C is depth 2
   * and A -> B -> C -> D is depth 3. It is the number of passes that changed the active set,
   * minus one. 0 for a cycle.
   */
  depth: number;
  /** chain: ids of the modifiers involved, in order of first change (not a traced path). */
  chainIds: string[];
  /** cycle: modifier ids that switch inside the loop, in order; the first id repeats at the end. */
  cycleIds: string[];
  /** The diagnosis hit its own pass limit, so `depth` is a lower bound. */
  exceededLimit: boolean;
}

/** Extra passes the diagnosis may run past the evaluation cap. */
export const DIAGNOSIS_EXTRA_PASSES = 32;

const keyOf = (s: ActiveState): string => s.join(',');

function symmetricDiff(a: ActiveState, b: ActiveState): number[] {
  const sa = new Set(a);
  const sb = new Set(b);
  return [...a.filter((i) => !sb.has(i)), ...b.filter((i) => !sa.has(i))].sort((x, y) => x - y);
}

function flippedIds(
  states: readonly ActiveState[],
  from: number,
  ids: readonly string[],
  wrapTo?: number,
): string[] {
  const out: string[] = [];
  const add = (a: ActiveState, b: ActiveState) => {
    for (const idx of symmetricDiff(a, b)) {
      const id = ids[idx];
      if (id !== undefined && !out.includes(id)) out.push(id);
    }
  };
  for (let i = from + 1; i < states.length; i++) add(states[i - 1]!, states[i]!);
  if (wrapTo !== undefined) add(states[states.length - 1]!, states[wrapTo]!);
  return out;
}

/**
 * Classify an iteration that did not show a stable state within the cap.
 *
 * @param history  active sets seen so far: the seed, then the result of each pass. Neighbours
 *                 must differ (otherwise the iteration would have settled).
 * @param advance  one more pass from an active set; must be free of side effects.
 * @param ids      modifier id per candidate index.
 */
export function diagnoseConditionChain(
  history: readonly ActiveState[],
  advance: (state: ActiveState) => ActiveState,
  ids: readonly string[],
): ConditionChainDiagnosis {
  const states: ActiveState[] = [...history];
  const seen = new Map<string, number>();
  states.forEach((s, i) => seen.set(keyOf(s), i));

  for (let n = 0; n < DIAGNOSIS_EXTRA_PASSES; n++) {
    const next = advance(states[states.length - 1]!);
    const hit = seen.get(keyOf(next));
    if (hit !== undefined) {
      if (hit === states.length - 1) {
        // `next` repeats the last state: stable. The changing passes are states[1..last].
        return {
          kind: 'chain',
          depth: Math.max(states.length - 2, 0),
          chainIds: flippedIds(states, 0, ids),
          cycleIds: [],
          exceededLimit: false,
        };
      }
      const loop = flippedIds(states, hit, ids, hit);
      return {
        kind: 'cycle',
        depth: 0,
        chainIds: [],
        cycleIds: loop.length > 0 ? [...loop, loop[0]!] : [],
        exceededLimit: false,
      };
    }
    seen.set(keyOf(next), states.length);
    states.push(next);
  }

  // Budget exhausted. One read-only peek classifies the last recorded state
  // without adding it: if it is already stable, the depth is exact.
  const peek = advance(states[states.length - 1]!);
  const peekHit = seen.get(keyOf(peek));
  if (peekHit === states.length - 1) {
    return {
      kind: 'chain',
      depth: Math.max(states.length - 2, 0),
      chainIds: flippedIds(states, 0, ids),
      cycleIds: [],
      exceededLimit: false,
    };
  }
  if (peekHit !== undefined) {
    const loop = flippedIds(states, peekHit, ids, peekHit);
    return {
      kind: 'cycle',
      depth: 0,
      chainIds: [],
      cycleIds: loop.length > 0 ? [...loop, loop[0]!] : [],
      exceededLimit: false,
    };
  }
  return {
    kind: 'chain',
    depth: Math.max(states.length - 2, 0),
    chainIds: flippedIds(states, 0, ids),
    cycleIds: [],
    exceededLimit: true,
  };
}
