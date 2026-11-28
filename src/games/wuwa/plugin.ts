import type { GamePlugin } from '../../engine/types';
import { loadWuwaData } from './loadData';
import { wuwaSampleInput } from './sample';
import { collectWuwaModifiers, resolveWuwaBaseStat, resolveWuwaMotionValue, validateWuwaInput } from './stats';
import { wuwaZones } from './zones';

export const wuwaPlugin: GamePlugin = {
  id: 'wuwa',
  displayName: '鸣潮',
  schemaVersion: 1,
  tags: ['element:spectro', 'element:electro', 'basic', 'heavy', 'skill', 'liberation', 'intro', 'outro', 'echo'],
  tagLabels: {
    'element:spectro': '衍射',
    'element:electro': '导电',
    spectro: '衍射',
    electro: '导电',
    broadblade: '迅刀',
    rectifier: '音感仪',
    basic: '普攻',
    heavy: '重击',
    skill: '共鸣技能',
    liberation: '共鸣解放',
    intro: '变奏',
    outro: '延奏',
    echo: '声骸技能',
  },
  zones: wuwaZones,
  loadData: loadWuwaData,
  collectModifiers: collectWuwaModifiers,
  resolveBaseStat: resolveWuwaBaseStat,
  resolveMotionValue: resolveWuwaMotionValue,
  validate: validateWuwaInput,
  sampleInput: wuwaSampleInput,
};
