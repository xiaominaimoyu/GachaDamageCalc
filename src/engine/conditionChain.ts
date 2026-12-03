// Diagnosis for the condition/panel iteration in `evaluate`. The iteration is capped at
// three passes. When it has not settled, the cause is either a chain of conditions that
// is simply deeper than the cap ("chain-too-deep": a stable state exists further on) or
// a loop that never settles ("cycle"). This module only classifies; it never changes
// which modifiers apply, so the numbers stay those of the third pass.

/** An active set, as ascending indices into the candidate list. */
export type ActiveState = readonly number[];

export type ConditionChainKind = 'chain-too-deep' | 'cycle';

export interface ConditionChainDiagnosis {
  kind: ConditionChainKind;
  /** Stable id of the chain: the modifier ids that changed, in order of first change. */
  chainId: string;
  /** chain-too-deep: number of passes that changed the active set before it settled. */
  depth: number;
  /** cycle: number of passes in one turn of the loop; 0 for chain-too-deep. */
  period: number;
  /** chain-too-deep: the third pass is not the stable state (numbers differ from it). */
  truncated: boolean;
  /** chain-too-deep: the diagnosis hit its own pass limit, `depth` is a lower bound. */
  exceededLimit: boolean;
}

/** Extra passes the diagnosis may run past the evaluation cap. */
export const DIAGNOSIS_EXTRA_PASSES = 32;

export const CHAIN_ID_PREFIX = 'cond-chain:';

const keyOf = (s: ActiveState): string => s.join(',');

function symmetricDiff(a: ActiveState, b: ActiveState): number[] {
  const sa = new Set(a);
  const sb = new Set(b);
  return [...a.filter((i) => !sb.has(i)), ...b.filter((i) => !sa.has(i))].sort((x, y) => x - y);
}

/**
 * Classify an iteration that did not settle within the cap.
 *
 * @param history  active sets seen so far: the seed, then the result of each pass. Neighbours
 *                 must differ (otherwise the iteration would have settled).
 * @param advance  one more pass from an active set; must be free of side effects.
 * @param ids      modifier id per candidate index, for the chain id.
 * @param cap      passes the evaluation itself ran (the third pass is `history[cap]`).
 */
export function diagnoseConditionChain(
  history: readonly ActiveState[],
  advance: (state: ActiveState) => ActiveState,
  ids: readonly string[],
  cap: number,
): ConditionChainDiagnosis {
  const states: ActiveState[] = [...history];
  const seen = new Map<string, number>();
  states.forEach((s, i) => seen.set(keyOf(s), i));

  let kind: ConditionChainKind = 'chain-too-deep';
  let period = 0;
  let exceededLimit = true;
  let depth = states.length - 1;

  for (let n = 0; n < DIAGNOSIS_EXTRA_PASSES; n++) {
    const next = advance(states[states.length - 1]!);
    const hit = seen.get(keyOf(next));
    if (hit !== undefined) {
      exceededLimit = false;
      if (hit === states.length - 1) {
        depth = states.length - 1; // `next` repeats the last state: it is stable
      } else {
        kind = 'cycle';
        period = states.length - hit;
      }
      break;
    }
    seen.set(keyOf(next), states.length);
    states.push(next);
    depth = states.length - 1;
  }

  const changed: string[] = [];
  for (let i = 1; i < states.length; i++) {
    for (const idx of symmetricDiff(states[i - 1]!, states[i]!)) {
      const id = ids[idx];
      if (id !== undefined && !changed.includes(id)) changed.push(id);
    }
  }

  return {
    kind,
    chainId: `${CHAIN_ID_PREFIX}${changed.join('>')}`,
    depth: kind === 'cycle' ? 0 : depth,
    period,
    truncated: kind === 'chain-too-deep' && (exceededLimit || depth > cap),
    exceededLimit: kind === 'chain-too-deep' && exceededLimit,
  };
}
