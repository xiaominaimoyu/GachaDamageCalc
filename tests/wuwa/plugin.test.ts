import { describe, expect, it } from 'vitest';
import { wuwaPlugin } from '../../src/games/wuwa/plugin';

describe('plugin display labels', () => {
  it('each weapon type keeps its own label; broadblade is 长刃, swiftblade is 迅刀', () => {
    expect(wuwaPlugin.tagLabels.broadblade).toBe('长刃');
    expect(wuwaPlugin.tagLabels.swiftblade).toBe('迅刀');
    expect(wuwaPlugin.tagLabels.broadblade).not.toBe(wuwaPlugin.tagLabels.swiftblade);
  });

  it('every element and weapon type used by the first-batch data has a label', async () => {
    const data = await wuwaPlugin.loadData();
    for (const c of Object.values(data.characters)) {
      expect(wuwaPlugin.tagLabels[c.element], c.id).toBeTruthy();
      expect(wuwaPlugin.tagLabels[c.weaponType], c.id).toBeTruthy();
    }
    expect(wuwaPlugin.tagLabels.rectifier).toBe('音感仪');
  });

  it('first-batch elements and weapons: 今汐 衍射 + 长刃, 守岸人 衍射 + 音感仪, 心 导电 + 音感仪', async () => {
    const data = await wuwaPlugin.loadData();
    const show = (id: string) => {
      const c = data.characters[id]!;
      return [wuwaPlugin.tagLabels[c.element], wuwaPlugin.tagLabels[c.weaponType]];
    };
    expect(show('char.jinhsi')).toEqual(['衍射', '长刃']);
    expect(show('char.shorekeeper')).toEqual(['衍射', '音感仪']);
    expect(show('char.hsin')).toEqual(['导电', '音感仪']);
  });
});
