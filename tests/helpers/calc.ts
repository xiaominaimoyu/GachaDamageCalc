import { evaluate } from '../../src/engine';
import type { CalcResult, EvaluateOptions } from '../../src/engine';
import { wuwaPlugin } from '../../src/games/wuwa/plugin';
import type { CalcInput, GameData } from '../../src/schema/types';
import { gameData, input } from './builders';

export function calc(i: CalcInput = input(), data: GameData = gameData(), options?: EvaluateOptions): CalcResult {
  return evaluate(wuwaPlugin, data, i, options);
}

export function zoneValue(result: CalcResult, key: string, step = 0): number {
  const z = result.steps[step]?.zones.find((x) => x.key === key);
  if (!z) throw new Error(`zone ${key} missing`);
  return z.value;
}
