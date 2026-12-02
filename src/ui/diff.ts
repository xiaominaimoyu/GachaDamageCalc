// Before/after comparison of two calculation results. Pure: no DOM, no storage.
// Steps align by position only; when the rotation length changes the per-step
// rows are reference-only and the totals carry the meaning.

import type { CalcMode, CalcResult } from '../engine';

export interface Snapshot {
  id: string;
  at: string;
  label: string;
  result: CalcResult;
}

export type DiffStatus = 'add' | 'minus' | 'same';

export interface ModeDiff {
  status: DiffStatus;
  delta: number;
  /** Relative to the "before" value; null when the before value is 0. */
  percent: number | null;
}

export interface StepDiff {
  stepIndex: number;
  kind: 'both' | 'added' | 'removed';
  modes: Record<CalcMode, ModeDiff>;
}

export interface ResultDiff {
  total: Record<CalcMode, ModeDiff>;
  steps: StepDiff[];
  rotationChanged: boolean;
}

const MODES: CalcMode[] = ['noCrit', 'crit', 'expected'];
const EPS = 1e-9;

export function diffMode(before: number, after: number): ModeDiff {
  const delta = after - before;
  const status: DiffStatus = Math.abs(delta) <= EPS ? 'same' : delta > 0 ? 'add' : 'minus';
  return { status, delta, percent: before !== 0 ? (delta / before) * 100 : null };
}

function tripleDiff(a: Record<CalcMode, number> | undefined, b: Record<CalcMode, number> | undefined): Record<CalcMode, ModeDiff> {
  const out = {} as Record<CalcMode, ModeDiff>;
  for (const m of MODES) out[m] = diffMode(a?.[m] ?? 0, b?.[m] ?? 0);
  return out;
}

export function diffResults(a: CalcResult, b: CalcResult): ResultDiff {
  const steps: StepDiff[] = [];
  const n = Math.max(a.steps.length, b.steps.length);
  for (let i = 0; i < n; i++) {
    const sa = a.steps[i];
    const sb = b.steps[i];
    steps.push({
      stepIndex: i,
      kind: sa && sb ? 'both' : sa ? 'removed' : 'added',
      modes: tripleDiff(sa?.single, sb?.single),
    });
  }
  return {
    total: tripleDiff(
      { noCrit: a.totalNoCrit, crit: a.totalCrit, expected: a.totalExpected },
      { noCrit: b.totalNoCrit, crit: b.totalCrit, expected: b.totalExpected },
    ),
    steps,
    rotationChanged: a.steps.length !== b.steps.length,
  };
}