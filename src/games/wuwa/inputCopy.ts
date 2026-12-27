// Copy and keys for the new-algorithm input controls (enemy tier, harmony pair,
// stack gates, capped convert). The shared UI renders these strings; it holds none.
// Wording follows the design draft input-controls-design and the U3 copy sheet.

import type { CoverageNote, PluginInputs } from '../../engine/types';
import { getCatalogued } from '../../catalog';
import { concertoFinalBonus } from './formulas';
import { hackPolicyPanel } from './hackPolicyPanel';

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
  resultMechanismNotes: [
    {
      mechanism: 'hack',
      text: '本轮含骇破伤害。骇破的结算规则尚未核实，无论使用默认设置还是自行更改，计算结果都只是估计。',
    },
    {
      mechanism: 'hengxie',
      text: '本轮含恒谐伤害。除无视敌人防御外，恒谐相关规则未经核实（未经官方确认）。计算结果只是估计。',
    },
  ],
  coverage: (data) => {
    const records: CoverageNote[] = [];
    const anna = getCatalogued(data.characters, 'char.an-na');
    if (anna && anna.skills.length === 0) {
      records.push({
        kind: 'character',
        id: anna.id,
        text: '安娜的基础属性、共鸣链与部分被动已收录。技能倍率基数尚未公布，技能暂未录入；突破加成的来源记载不一致，暂未录入。',
        skillEmpty: '该角色的技能倍率基数尚未公布，技能暂未录入，这里没有可展示的数字。',
        skillToast: '该角色的技能倍率基数尚未公布，技能暂未录入，无法加入计算。',
      });
    }
    for (const id of ['echoset.xue-ji-quan-yu-zhi-lu', 'echoset.xin-huai-ming-ri-zhi-shi']) {
      const set = getCatalogued(data.echoSets, id);
      if (set && Object.hasOwn(set.pieces, 2) && !Object.hasOwn(set.pieces, 5)) {
        records.push({
          kind: 'echoSet',
          id: set.id,
          text: '「' + set.name + '」已收录 2 件套效果；5 件套效果暂未录入，不参与计算。',
        });
      }
    }
    const present = [
      getCatalogued(data.characters, 'char.an-na'),
      getCatalogued(data.weapons, 'weapon.w1582828759345307648'),
      getCatalogued(data.weapons, 'weapon.w1584196849151541248'),
      getCatalogued(data.echoSets, 'echoset.xue-ji-quan-yu-zhi-lu'),
      getCatalogued(data.echoSets, 'echoset.xin-huai-ming-ri-zhi-shi'),
    ].some((r) => r !== undefined);
    const general = present
      ? [
          '恒谐伤害链已提供：恒谐伤害无视敌人 100% 防御；同一敌人只能被附加一种偏移。恒谐倍率基数等其余结算规则尚未公布，相关估算标注为未核实；恒谐技能尚未录入。',
          '其他尚未公布官方数值的角色、武器与套装不在台账列出，也不参与计算。',
        ]
      : [];
    return { records, general };
  },
  issueTargets: { 'base.tier-missing': 'field-enemy-tier' },
  policyPanels: [hackPolicyPanel],
};
