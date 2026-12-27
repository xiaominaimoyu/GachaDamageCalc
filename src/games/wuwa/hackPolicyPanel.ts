// Copy and visibility for the 骇破 policy panel in the control deck.
// Keys, allowed values and defaults are taken from HACK_SWITCHES, never restated here,
// so the panel always shows the code defaults (offsetExclusivity defaults to warn,
// although coexist is listed first).

import { getCatalogued } from '../../catalog';
import type { PolicyPanelSpec, PolicyPanelSwitch } from '../../engine/types';
import type { CalcInput, GameData } from '../../schema/types';
import { HACK_SWITCHES } from './mechanisms';

interface HackSwitchCopy {
  label: string;
  optionLabels: Record<string, string>;
  evidence: string;
  hint: string;
  detail?: string;
}

const COPY: Record<string, HackSwitchCopy> = {
  hackCanCrit: {
    label: '骇破伤害是否暴击',
    optionLabels: { off: '不计入暴击', on: '计入暴击' },
    evidence: '依据：未见相关资料',
    hint: '未核实：骇破伤害能否暴击，目前没有直接资料。改为「计入暴击」后，暴击和期望结果会按暴击率、暴击伤害计算；选择「不计入暴击」时，三种计算模式的结果相同。',
    detail: '没有找到骇破能否暴击的资料，只有与震谐相似的类比，而震谐不暴击的说法也只有单一来源。',
  },
  hackEatsAmplify: {
    label: '骇破伤害是否计入加深与易伤',
    optionLabels: { off: '不计入加深与易伤', on: '计入加深与易伤' },
    evidence: '依据：未见相关资料',
    hint: '未核实：通用加深和目标易伤是否作用于骇破伤害，目前没有资料。改为「计入」后，加深区和易伤区会同时加入骇破估算；两项不能分别设置。骇破专属增伤不受此项控制。',
    detail: '存在另一方向的线索：骇破至少有专属增伤通道，但这不能说明通用加深和易伤是否生效。',
  },
  hackEatsBonus: {
    label: '骇破伤害是否计入加成',
    optionLabels: { off: '不计入加成', on: '计入加成' },
    evidence: '依据：未见相关资料',
    hint: '未核实：伤害加成是否作用于骇破伤害，目前没有资料。改为「计入加成」后，骇破估算会乘入加成区；改回「不计入」则跳过该区。',
  },
  hackEatsDef: {
    label: '骇破伤害是否计入防御',
    optionLabels: { on: '计入敌人防御', off: '不计入敌人防御' },
    evidence: '依据：类比推测',
    hint: '未核实：骇破伤害是否受敌人防御影响，目前只是参照震谐的推测。改为「不计入」后，估算会去掉防御减伤，数值通常升高；无视防御和降低防御也不再影响骇破伤害。此项不表示骇破已确认无视防御。',
    detail: '参照震谐推测，没有实测。',
  },
  hackEatsRes: {
    label: '骇破伤害是否计入抗性',
    optionLabels: { on: '计入敌人抗性', off: '不计入敌人抗性' },
    evidence: '依据：类比推测',
    hint: '未核实：骇破伤害是否受敌人抗性影响，目前只是参照震谐的推测。改为「不计入」后，估算会去掉抗性区，减抗和无视抗性也不再影响骇破伤害。正抗性时结果升高，负抗性时结果可能降低。',
    detail: '参照震谐推测，没有实测；响应伤害带有属性。',
  },
  hackEatsHarmony: {
    label: '骇破伤害是否计入谐度增幅',
    optionLabels: { on: '计入谐度增幅', off: '不计入谐度增幅' },
    evidence: '依据：推测',
    hint: '未核实：倍率说明没有写明骇破是否受谐度增幅影响。改为「不计入」后，谐度增幅不再加入骇破估算。',
    detail: '倍率文本写为「基础倍率 + 偏谐系数」，没有说明是否受谐度增幅影响。',
  },
  offsetExclusivity: {
    label: '骇破与震谐同时出现时',
    optionLabels: {
      coexist: '两者都计算，不提示',
      warn: '两者都计算，仅提示',
      keepHack: '只保留骇破，震谐按 0 计算',
      keepResonance: '只保留震谐，骇破按 0 计算',
    },
    evidence: '依据：单一社区来源',
    hint: '未核实：骇破与震谐偏移如何影响整轮伤害，目前只有一篇社区帖的观察。默认只提示，不改数值。「只保留」的两个选项会把整轮中另一类伤害全部按 0 计算，不考虑施加先后。',
    detail:
      '一篇社区帖观察到两种偏移会互相覆盖，官方文本未说明骇破与震谐之间的这一结算方式。同一敌人只能有一种偏移、新偏移会移除原偏移，这条一般规则没有说明整轮伤害应如何取舍，因此这里的任一选项都不能视为已公布的规则。',
  },
  hackBoostStacking: {
    label: '倍率提升的叠加方式',
    optionLabels: { add: '各项相加', multiply: '各项分别相乘，同组内仍相加' },
    evidence: '依据：未见相关资料',
    hint: '未核实：多项骇破倍率提升是相加还是相乘，目前没有资料。「各项相加」先把所有提升加总；「分别相乘」将不同组的提升分别计算后相乘，同一组内仍相加。此项同时作用于通用和技能专属倍率提升，不影响骇破专属增伤区。',
  },
  hackBoostCombine: {
    label: '通用与技能专属倍率提升',
    optionLabels: { sameZone: '合并为一个乘区', separateZone: '分为两个乘区后相乘' },
    evidence: '依据：未见相关资料',
    hint: '未核实：通用骇破倍率提升与某个技能专属的倍率提升是否在同一区计算，目前没有资料。「合并」时两类提升放在同一区，按上一项选择的方式叠加；「分开」时两类各自成区，再将两个区相乘。',
    detail: '正式资料记录过「骇破伤害倍率提升」这一字段，但没有说明通用与技能专属提升如何合并。',
  },
};

const switches: PolicyPanelSwitch[] = HACK_SWITCHES.map((def) => {
  const copy = COPY[def.key];
  if (copy === undefined) throw new Error(`missing panel copy for ${def.key}`);
  return {
    key: def.key,
    options: def.options,
    default: def.default,
    label: copy.label,
    optionLabels: copy.optionLabels,
    evidence: copy.evidence,
    hint: copy.hint,
    ...(copy.detail === undefined ? {} : { detail: copy.detail }),
  };
});

function mechanismOf(data: GameData, characterId: string, skillId: string | undefined): string | undefined {
  if (skillId === undefined) return undefined;
  const own = getCatalogued(data.characters, characterId)?.skills.find((s) => s.id === skillId);
  if (own) return own.mechanism;
  for (const c of Object.values(data.characters)) {
    const found = c.skills.find((s) => s.id === skillId);
    if (found) return found.mechanism;
  }
  return undefined;
}

/** Shown when the main character has a 骇破 skill, or any rotation step uses one. */
export function hackPanelVisible(input: CalcInput, data: GameData): boolean {
  const main = getCatalogued(data.characters, input.main.characterId);
  if (main?.skills.some((s) => s.mechanism === 'hack')) return true;
  return input.rotation.steps.some((step) => mechanismOf(data, input.main.characterId, step.action.skillId) === 'hack');
}

export const hackPolicyPanel: PolicyPanelSpec = {
  id: 'hack',
  title: '骇破伤害估算口径',
  badge: '全部未核实',
  intro:
    '以下 9 项决定本站如何估算骇破伤害。这些结算规则均未核实，切换只改变本站的估算方式。未计入的项目不代表游戏中不生效。',
  defaultNote: '默认设置用于保持原有的估算方式，不代表已确认的游戏规则。即使恢复默认，结果仍标为未核实。',
  dataNote: '当前尚未收录骇破技能及其基础数值。切换这里的选项不会补充缺失的数据。',
  sections: [
    { title: '伤害增益', note: '决定骇破伤害是否计入暴击、加深、易伤和加成。', keys: ['hackCanCrit', 'hackEatsAmplify', 'hackEatsBonus'] },
    { title: '防御、抗性与谐度', note: '决定骇破伤害是否计入防御、抗性和谐度增幅。', keys: ['hackEatsDef', 'hackEatsRes', 'hackEatsHarmony'] },
    { title: '偏移处理', note: '同一轮次同时含骇破与震谐伤害时，决定如何处理这两类伤害。', keys: ['offsetExclusivity'] },
    {
      title: '倍率提升的合并方式',
      note: '决定骇破倍率提升各项之间，以及通用与技能专属倍率提升之间如何合并。',
      keys: ['hackBoostStacking', 'hackBoostCombine'],
    },
  ],
  switches,
  copy: {
    defaultSuffix: '（默认）',
    unverified: '未核实',
    statusDefault: '默认',
    statusChanged: '已更改',
    resetOne: '恢复此项默认',
    resetAll: '恢复骇破默认设置',
    resetNote: '仅恢复骇破的 9 项设置，不影响其他机制。',
    summaryDefault: '当前使用默认设置',
    summaryChanged: '9 项中有 {count} 项已更改',
    invalid: '「{label}」的设置无效，已按默认值「{defaultLabel}」估算。请重新选择，或恢复此项默认。',
  },
  visible: hackPanelVisible,
};
