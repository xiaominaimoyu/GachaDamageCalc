// Game registry: adding a game = one new directory under src/games, one under data, one line here.
import type { GamePlugin } from '../engine/types';
import { wuwaPlugin } from './wuwa/plugin';

export const gamePlugins: readonly GamePlugin[] = [wuwaPlugin];

export function findPlugin(id: string): GamePlugin | undefined {
  return gamePlugins.find((p) => p.id === id);
}
