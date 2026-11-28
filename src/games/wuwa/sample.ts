import type { CalcInput, GameData } from '../../schema/types';
import { jinhsiStep4Rotation } from './scenario';

/** Ready-made example input for the UI: step 4 of the first-batch rotation with default conditions. */
export function wuwaSampleInput(data: GameData): CalcInput {
  return jinhsiStep4Rotation(data.manifest.dataVersion);
}
