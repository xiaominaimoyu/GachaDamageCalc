// Copy and keys for the new-algorithm input controls (enemy tier, harmony pair,
// stack gates, capped convert). The shared UI renders these strings; it holds none.
// Wording follows the design draft input-controls-design and the U3 copy sheet.

import type { PluginInputs, UnverifiedSwitchesSpec } from '../../engine/types';
import { concertoFinalBonus } from './formulas';
import { HACK_SWITCHES } from './mechanisms';


const HACK_SWITCH_COPY: Record<string, { label: string; options: Record<string, string> }> = {
  hackCanCrit: {
    label: '骇破伤害是否参与暴击',
    options: { off: '不参与暴击', on: '参与暴击' },
  },
  hackEatsAmplify: {
    label: '骇破伤害是否计入加深与易伤',
    options: { off: '不计入', on: '计入' },
  },
  hackEatsBonus: {
    label: '骇破伤害是否计入加成',
    options: { off: '不计入', on: '计入' },
  },
  hackEatsDef: {
    label: '骇破伤害是否计入防御',
    options: { on: '计入', off: '不计入' },
  },
  hackEatsRes: {
    label: '骇破伤害是否计入抗性',
    options: { on: '计入', off: '不计入' },
  },
  hackEatsHarmony: {
    label: '骇破伤害是否计入谐度增幅',
    options: { on: '计入', off: '不计入' },
  },
  offsetExclusivity: {
    label: '骇破与震谐偏移的互斥处理',
    options: {
      coexist: '可以并存，不处理',
      warn: '同时出现时只提示，不改数值',
      keepHack: '同时出现时只计骇破伤害',
      keepResonance: '同时出现时只计震谐伤害',
    },
  },
  hackBoostStacking: {
    label: '倍率提升区内的叠加方式',
    options: { add: '区内相加', multiply: '区内相乘' },
  },
  hackBoostCombine: {
    label: '通用与技能专属倍率提升是否同区',
    options: { sameZone: '放在同一乘区', separateZone: '分成两个乘区' },
  },
};

function hackUnverifiedSwitches(): UnverifiedSwitchesSpec {
  const items = HACK_SWITCHES.map((sw) => {
    const copy = HACK_SWITCH_COPY[sw.key];
    if (copy === undefined) throw new Error(`missing copy for switch ${sw.key}`);
    return {
      key: sw.key,
      label: copy.label,
      defaultValue: sw.default,
      options: sw.options.map((value) => {
        const label = copy.options[value];
        if (label === undefined) throw new Error(`missing option copy for ${sw.key}`);
        return { value, label };
      }),
    };
  });
  return {
    groupTitle: '骇破口径',
    groupNote: '这些开关的默认值来自社区推断，未经官方确认，全部标为「未核实」。只影响骇破伤害。计算结果只是估计。',
    badge: '未核实',
    badgeAria: '未核实：社区推断，未经官方确认',
    help: '默认值来自社区推断，未经官方确认。改变选项会改变骇破伤害的估计结果。',
    items,
  };
}

export const wuwaInputs: PluginInputs = {
  enemyTier: {
    label: '敌人档位',
    help: '只用于按档位取固定基数的技能。按精确档位查表，不在表中的值不会改用邻近档或面板。',
    valueEmpty: '未选择',
    optionLabel: '档位 {n}',
    optionOutOfTable: '档位 {n}（不在当前技能表中）',
    optionWithBase: '档位 {n} · 基数 {value}',
    hintWhenOk: '第 {stepList} 步将按档位 {n} 取基数。',
    errorMissing: '尚未选择敌人档位。按档位取基数的步骤无法给出数字。',
    errorNotInTable: '档位 {n} 不在第 {stepList} 步技能的档位表中（不使用邻近档）。',
    clear: '清除档位',
    groupNote: '与敌人等级不是同一件事。等级仍按原规则参与防御等计算。',
  },
  harmony: {
    ampKey: 'harmonyAmp',
    respondersKey: 'harmonyResponders',
    modifierId: 'policy.harmony.final',
    preview: (amp, responders) => ({
      bonus: concertoFinalBonus(amp, responders),
      ampUsed: Math.max(0, amp),
      layers: 1 + Math.max(0, Math.floor(responders)),
    }),
    copy: {
      groupTitle: '集谐',
      ampLabel: '谐度破坏增幅',
      ampHelp: '以「点」为单位。两项都填写后，才会在最终伤害区计入一条加算。',
      ampValueUnit: '{n} 点',
      respondersLabel: '响应人数',
      respondersHelp: '层数 = 1 + 响应人数（向下取整，负数按 0）。',
      respondersValueUnit: '{n} 人 · 层数 {layers}',
      placeholder: '未填',
      previewOk: '预估最终伤害加算 {pct}（0.12% × {ampUsed} × {layers}）。计算结果只是估计。',
      previewPartial: '两项都填写后才会计入最终伤害区。现在缺「{missing}」，这条加算未生成。',
      previewEmpty: '未填写，不计入这条加算，与未使用该政策时的结果一致。',
      warnNegativeAmp: '增幅为负，公式按 0 点计入。输入值仍保留，便于对照。',
      warnNonIntegerResponders: '计算时按整数 {floored} 计入（向下取整）。',
      warnAmpUnusual: '增幅不在常见输入范围内。这不是官方上限，计算仍用你输入的值，结果只是估计。',
      warnRespondersUnusual: '响应人数不在常见输入范围内。这不是官方上限，计算仍按公式取层数。',
      invalidNumber: '这里只接受有限数字，刚才的内容没有写入。',
      clearAmp: '清除增幅',
      clearResponders: '清除响应人数',
      zoneChip: '含集谐终伤',
    },
  },
  stackGate: {
    gateUnmet: '需要至少 {count} 层，当前 {current} 层。「{depLabel}」未生效。',
    gateMet: '已达到 {count} 层门槛，「{depLabel}」生效中。',
    gateManyUnmet: '{n} 项增益未达到层数门槛。',
    noSlider: '该来源按在场 1 层、不在场 0 层计算，没有层数滑杆。需要至少 {count} 层时，请打开对应开关。',
    drawerReasonUnmet: '层数未达标：{srcLabel} 当前 {current}，需要至少 {count}',
    drawerReasonSourceOff: '层数来源未生效：{srcLabel} 当前按 0 层计，需要至少 {count}',
  },
  convert: {
    groupTitle: '属性转化',
    help: '按转化前的面板计算：每满一段来源加一段目标，不超过上限。同一批转化互相不读取对方的结果。',
    meter: '{label}：{value} / 上限 {cap}',
    formula: '来源 {statLabel} {source}，每 {per} 得 {gain}，上限 {cap}，当前 {steps} 段 → {value}',
    chipCapped: '已封顶',
    chipOpen: '未满额',
    chipZero: '未产生转化',
    chipUnknown: '来源不在面板快照中，按 0 计算',
    chipInactive: '本步未生效',
    chipDuplicate: '编号重复',
    helpDuplicate: '有多条修饰器共用同一个编号，转化来源可能和计算结果不一致，因此不判断是否满额或封顶。',
    drawerSection: '属性转化',
    drawerCapped: '已封顶：转化结果 {value}，已达上限 {cap}',
    drawerCappedOver: '已封顶：按来源本可得到 {raw}，已按上限 {cap} 计入',
    drawerZero: '未产生转化：来源 {source} 还不够一段（每 {per} 为一段）。',
    drawerUnknown: '来源 {stat} 不在面板快照中，按 0 计算。',
    rowAria: '{label}，已封顶，计入 {value}，上限 {cap}',
    statLabels: {
      hp: '生命',
      atk: '攻击',
      def: '防御',
      critRate: '暴击率',
      critDmg: '暴击伤害',
      energyRegen: '共鸣效率',
    },
    flatStats: ['hp', 'atk', 'def'],
  },
  unverifiedSwitches: hackUnverifiedSwitches(),
  issueTargets: { 'base.tier-missing': 'field-enemy-tier' },
};
