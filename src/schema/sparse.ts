import type { SparseTable } from './types';

/**
 * Exact-level lookup in a sparse table. Missing levels are NOT interpolated
 * (plan 2.4): the caller must show "level not entered".
 */
export function lookupSparse(table: SparseTable, level: number): number | undefined {
  return table.points.find((p) => p.level === level)?.value;
}

/**
 * Base-stat lookup that fills gaps between recorded breakpoints by linear interpolation.
 * Never extrapolates: a level outside the recorded range is still "not entered".
 * Skill motion values must keep using lookupSparse -- their levels are discrete.
 */
export function lookupInterpolated(
  table: SparseTable,
  level: number,
): { value: number; interpolated: boolean } | undefined {
  const exact = lookupSparse(table, level);
  if (exact !== undefined) return { value: exact, interpolated: false };
  const sorted = [...table.points].sort((a, b) => a.level - b.level);
  const first = sorted[0];
  const last = sorted[sorted.length - 1];
  if (first === undefined || last === undefined) return undefined;
  if (level < first.level || level > last.level) return undefined;
  for (let i = 1; i < sorted.length; i++) {
    const lo = sorted[i - 1]!;
    const hi = sorted[i]!;
    if (level > lo.level && level < hi.level) {
      const t = (level - lo.level) / (hi.level - lo.level);
      return { value: lo.value + (hi.value - lo.value) * t, interpolated: true };
    }
  }
  return undefined;
}
