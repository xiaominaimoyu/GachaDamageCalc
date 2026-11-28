import type { SparseTable } from './types';

/**
 * Exact-level lookup in a sparse table. Missing levels are NOT interpolated
 * (plan 2.4): the caller must show "level not entered".
 */
export function lookupSparse(table: SparseTable, level: number): number | undefined {
  return table.points.find((p) => p.level === level)?.value;
}
