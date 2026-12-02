// The S6 韶光 reading switch: "single" must equal structure B numerically
// (校准记录 §7.2 identity), and the default must stay unchanged.
import { describe, expect, it } from 'vitest';
import { wuwaPlugin } from '../../src/games/wuwa/plugin';
import { input, member } from '../helpers/builders';
import { calc, zoneValue } from '../helpers/calc';
import type { GameData } from '../../src/schema/types';

const bingxing = (policies?: Record<string, string | number | boolean>) =>
  input({
    main: member({ characterId: 'char.jinhsi', chain: 6, weaponId: 'weapon.ages-of-harvest', weaponLevel: 90, refine: 5 }),
    rotation: {
      name: 'r',
      steps: [{ action: { id: 'a', skillId: 'char.jinhsi.jinglong', hitLabel: 'bingxing', skillLevel: 10 }, count: 1, toggles: [] }],
    },
    policies,
  });

describe('S6 韶光口径开关', () => {
  it('single equals structure B and both are ~0.71984 of the default mv', async () => {
    const data: GameData = await wuwaPlugin.loadData();
    const def = zoneValue(calc(bingxing(), data), 'mv');
    const single = zoneValue(calc(bingxing({ s6Double: 'single' }), data), 'mv');
    const structB = zoneValue(calc(bingxing({ mvStructure: 'B' }), data), 'mv');
    expect(single).toBeCloseTo(structB, 9);
    expect(single / def).toBeCloseTo(0.71984, 4);
  });

  it('default is unchanged when the policy is absent or double', async () => {
    const data: GameData = await wuwaPlugin.loadData();
    const def = zoneValue(calc(bingxing(), data), 'mv');
    expect(zoneValue(calc(bingxing({ s6Double: 'double' }), data), 'mv')).toBeCloseTo(def, 12);
  });
});