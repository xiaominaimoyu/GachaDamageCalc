import type { TagExpr } from '../schema/types';

/** Evaluate a tag expression against the tag set of an action. */
export function matchTags(expr: TagExpr, tags: ReadonlySet<string>): boolean {
  if (expr === 'always') return true;
  if ('any' in expr) return expr.any.some((t) => tags.has(t));
  if ('all' in expr) return expr.all.every((t) => tags.has(t));
  return !matchTags(expr.not, tags);
}

/** Target pattern match: exact, or prefix when the pattern ends with `*`. */
export function matchTarget(pattern: string, target: string): boolean {
  if (pattern.endsWith('*')) return target.startsWith(pattern.slice(0, -1));
  return pattern === target;
}
