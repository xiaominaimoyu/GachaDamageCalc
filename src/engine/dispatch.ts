// Dual-mode evaluation dispatch.
// Static mode invokes the existing `evaluate` directly with zero alteration.

import type { CalcInput, GameData } from '../schema/types';
import { evaluate } from './evaluate';
import { evaluateTimeline, type TimelineResult } from './timeline';
import type { CalcResult, EvaluateOptions, GamePlugin } from './types';

export type BuildEvaluation =
  | { mode: 'static'; result: CalcResult }
  | { mode: 'timeline'; result: TimelineResult };

/**
 * Evaluate a build in either static snapshot mode or timeline mode.
 * When `input.timeline` is omitted, `undefined`, or `enabled === false`, this delegates
 * directly to `evaluate` without cloning or mutating the input.
 */
export function evaluateBuild(
  plugin: GamePlugin,
  data: GameData,
  input: CalcInput,
  options: EvaluateOptions = {},
): BuildEvaluation {
  if (input.timeline === undefined) {
    return { mode: 'static', result: evaluate(plugin, data, input, options) };
  }
  if (
    input.timeline !== null &&
    typeof input.timeline === 'object' &&
    input.timeline.enabled === false
  ) {
    return { mode: 'static', result: evaluate(plugin, data, input, options) };
  }
  return { mode: 'timeline', result: evaluateTimeline(plugin, data, input, options) };
}
