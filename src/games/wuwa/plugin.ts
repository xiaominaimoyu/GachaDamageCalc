import type { GamePlugin } from '../../engine/types';
import type { GameData } from '../../schema/types';
import { loadWuwaData } from './loadData';
import { wuwaSampleInput } from './sample';
import { hsinInput, hsinStep5Defaults, jinhsiInput, jinhsiStep2Defaults, jinhsiStep4Rotation } from './scenario';
import { collectWuwaModifiers, resolveWuwaBaseStat, resolveWuwaMotionValue, resolveWuwaStatParts, validateWuwaInput, wuwaPanelSnapshot } from './stats';
import { wuwaInputs } from './inputCopy';
import { wuwaZones } from './zones';
import { chainFor } from './mechanisms';

export const wuwaPlugin: GamePlugin = {
  id: 'wuwa',
  displayName: '鸣潮',
  schemaVersion: 1,
  tags: ['element:spectro', 'element:electro', 'element:glacio', 'element:fusion', 'element:aero', 'element:havoc', 'basic', 'heavy', 'skill', 'liberation', 'intro', 'outro', 'echo'],
  tagLabels: {
    'element:spectro': '衍射',
    'element:electro': '导电',
    'element:glacio': '冷凝',
    'element:fusion': '热熔',
    'element:aero': '气动',
    'element:havoc': '湮灭',
    spectro: '衍射',
    electro: '导电',
    glacio: '冷凝',
    fusion: '热熔',
    aero: '气动',
    havoc: '湮灭',
    broadblade: '长刃',
    swiftblade: '迅刀',
    pistols: '佩枪',
    gauntlets: '臂铠',
    rectifier: '音感仪',
    basic: '普攻',
    heavy: '重击',
    skill: '共鸣技能',
    liberation: '共鸣解放',
    intro: '变奏',
    outro: '延奏',
    echo: '声骸技能',
  },
  hitLabels: {
    bingxing: '炳星',
    yiri: '熠日',
    h1: '第 1 段',
    h2: '第 2 段',
    h3: '第 3 段',
    h4: '第 4 段',
    h5: '第 5 段',
    h6: '第 6 段',
  },
  zones: wuwaZones,
  zonesFor: (action, input) => chainFor(action.mechanism, input.policies),
  mechanismLabels: { direct: '直伤', effect: '异常效应', resonance: '偏谐', hack: '骇破', hengxie: '恒谐' },
  critZoneKey: 'crit',
  inputs: wuwaInputs,
  loadData: loadWuwaData,
  collectModifiers: collectWuwaModifiers,
  resolveBaseStat: resolveWuwaBaseStat,
  resolveMotionValue: resolveWuwaMotionValue,
  resolveStatParts: resolveWuwaStatParts,
  panelSnapshot: wuwaPanelSnapshot,
  policyChoices: [
    {
      key: 'mvStructure',
      label: '倍率结构',
      options: [
        { value: 'A', label: '结构 A · (原始 + 加算) × (1 + 乘算)' },
        { value: 'B', label: '结构 B · 原始 × (1 + 乘算) + 加算' },
      ],
    },
    {
      key: 'defStrategy',
      label: '防御叠加',
      options: [
        { value: 'multiplicative', label: '乘算 · (1 − 无视) × (1 − 减防)' },
        { value: 'additive', label: '加算 · 1 − 无视 − 减防' },
      ],
    },
    {
      key: 's6Double',
      label: 'S6 韶光口径',
      options: [
        { value: 'double', label: '韶光吃两次 1.45（当前默认）' },
        { value: 'single', label: '韶光只吃一次 1.45' },
      ],
    },
  ],
  statOptions: [
    { value: 'atkPct', label: '攻击 %' },
    { value: 'atkFlat', label: '攻击 固定值' },
    { value: 'hpPct', label: '生命 %' },
    { value: 'hpFlat', label: '生命 固定值' },
    { value: 'defPct', label: '防御 %' },
    { value: 'defFlat', label: '防御 固定值' },
    { value: 'critRate', label: '暴击 %' },
    { value: 'critDmg', label: '暴击伤害 %' },
    { value: 'energyRegen', label: '共鸣效率 %' },
    { value: 'healingBonus', label: '治疗效果加成 %' },
    { value: 'bonus:all', label: '全伤害加成 %' },
    { value: 'bonus:basic', label: '普攻伤害加成 %' },
    { value: 'bonus:heavy', label: '重击伤害加成 %' },
    { value: 'bonus:skill', label: '共鸣技能伤害加成 %' },
    { value: 'bonus:liberation', label: '共鸣解放伤害加成 %' },
    { value: 'bonus:element:spectro', label: '衍射伤害加成 %' },
    { value: 'bonus:element:electro', label: '导电伤害加成 %' },
    { value: 'bonus:element:glacio', label: '冷凝伤害加成 %' },
    { value: 'bonus:element:fusion', label: '热熔伤害加成 %' },
    { value: 'bonus:element:aero', label: '气动伤害加成 %' },
    { value: 'bonus:element:havoc', label: '湮灭伤害加成 %' },
  ],
  validate: validateWuwaInput,
  validateTimelineBase: validateWuwaInput,
  sampleInput: wuwaSampleInput,
  presets: (data: GameData) => [
    { id: 'step4', label: '第 4 步 · 满增益龙喷', input: jinhsiStep4Rotation(data.manifest.dataVersion) },
    {
      id: 'step2',
      label: '第 2 步 · 首次变奏后',
      input: jinhsiInput(data.manifest.dataVersion, jinhsiStep2Defaults()),
    },
    {
      id: 'step5',
      label: '第 5 步 · 队友末段',
      input: hsinInput(data.manifest.dataVersion, hsinStep5Defaults()),
    },
  ],
};
