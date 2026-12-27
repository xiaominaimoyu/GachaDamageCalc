// Effect catalog helpers: recorded levels and stacks, status badges and
// neutral source names. Display text only; nothing here changes calculation.

import { getCatalogued } from '../catalog';
import type { Action, EffectRecord, GameData } from '../schema/types';

export const EFFECT_STATUS_BADGE = '二手草稿 · 未核实';

export const EFFECT_STATUS_HELP =
  '数值来自社区整理的二手资料，仍是草稿，未经官方确认。使用这些数值得到的结果只是估计。';

/** Effects that are not bound to a character, 光噪 first, then 风蚀, then 电磁, then by name. */
export function effectList(data: GameData): EffectRecord[] {
  const all = Object.values(data.effects ?? {}).filter((e) => e.mechanism === 'effect');
  const rank = (e: EffectRecord) =>
    e.id === 'effect.spectro-frazzle' ? 0 : e.id === 'effect.aero-erosion' ? 1 : e.id === 'effect.electro-flare' ? 2 : 3;
  return all.sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name, 'zh-CN'));
}

export function recordedStacks(effect: EffectRecord): number[] {
  return [...new Set(effect.stackBase.points.map((p) => p.stacks))].sort((a, b) => a - b);
}

export function recordedLevels(effect: EffectRecord): number[] {
  return [...new Set(effect.fixedBase.points.map((p) => p.level))].sort((a, b) => a - b);
}

function isContiguous(values: number[]): boolean {
  return values.every((v, i) => i === 0 || v === values[i - 1]! + 1);
}

/** "1–10" for a contiguous run, otherwise the recorded values listed one by one. */
export function stacksRangeText(effect: EffectRecord): string {
  const s = recordedStacks(effect);
  if (s.length === 0) return '';
  if (s.length === 1) return String(s[0]);
  return isContiguous(s) ? `${s[0]}–${s[s.length - 1]}` : s.join('、');
}

/** Recorded stacks only describe what is stored, never a stack cap. */
export function recordedStacksLabel(effect: EffectRecord): string {
  const range = stacksRangeText(effect);
  return range === '' ? '尚未收录层数' : `已录 ${range} 层`;
}

export function recordedLevelsLabel(effect: EffectRecord): string {
  const levels = recordedLevels(effect);
  if (levels.length === 0) return '尚未收录等级';
  if (levels.length === 1) return `仅收录 ${levels[0]} 级（Lv${levels[0]}）`;
  return `已录 ${isContiguous(levels) ? `${levels[0]}–${levels[levels.length - 1]}` : levels.join('、')} 级`;
}

export function oneStackBase(effect: EffectRecord): number | undefined {
  const levels = recordedLevels(effect);
  const level = levels.includes(90) ? 90 : levels[0];
  return effect.fixedBase.points.find((p) => p.level === level)?.value;
}

export function stackValue(effect: EffectRecord, stacks: number | undefined): number | undefined {
  if (stacks === undefined) return undefined;
  return effect.stackBase.points.find((p) => p.stacks === stacks)?.value;
}

/** Raw recorded precision, without rounding. */
export function rawNumber(value: number): string {
  return String(value);
}

export function statusBadge(effect: EffectRecord): string {
  const { confidence, status } = effect.provenance;
  if (confidence === 'secondary' && status === 'draft') return EFFECT_STATUS_BADGE;
  const c = confidence === 'secondary' ? '二手来源' : '一手来源';
  const s = status === 'draft' ? '草稿' : status === 'reviewed' ? '已核对' : '有争议';
  return `${c} · ${s} · 未核实`;
}

export function gameVersionLabel(version: string): string {
  if (version === 'community-2.x; 3.8-unverified') return '社区 2.x 口径；3.8 未核实';
  if (version === 'community-2026-12-27; 4.0-unverified') return '社区 2026-12-27 口径；4.0 未核实';
  return version;
}

/**
 * Neutral source names. Raw links are never rendered: one source link path
 * contains a game name, and raw notes contain unverified inferences.
 */
export function sourceDisplayName(source: { url?: string; locator?: string }): string {
  const url = source.url ?? '';
  const locator = source.locator ?? '';
  if (url.includes('forum.gamer.com.tw') && locator.includes('10860')) return '巴哈姆特社区帖 10860（页面日期 2025-07-28）';
  if (url.includes('github.com/ryanbenson/')) return '社区计算器源码（固定提交 b81e369）';
  if (url.includes('wikiwiki.jp') && locator.includes('電磁効果')) return 'wikiwiki 粉丝 wiki 电磁效应页';
  if (url.includes('wikiwiki.jp') && locator.includes('电磁系数 1')) return 'wikiwiki 粉丝 wiki 伤害计算式页（电磁系数不采用）';
  if (url.includes('wikiwiki.jp')) return 'wikiwiki 粉丝 wiki（页面更新 2026-11-18）';
  if (url.includes('game8.co')) return 'Game8 攻略页（更新 2025-10-14）';
  return '社区资料';
}

export const SOURCE_NOTES: Record<string, string[]> = {
  'effect.spectro-frazzle': [
    '光噪各层数值依据社区资料整理。1 层取粉丝 wiki 所给区间的中点，其余层数按该 wiki 的倍率计算。另一篇社区帖给出的整数与此略有差异，本站未将其视为确认值。攻略页仅作旁证。',
  ],
  'effect.aero-erosion': [
    '风蚀各层数值取粉丝 wiki 所给区间的中点。该 wiki 的数值由光噪的等级常数换算而来，不是独立测量，风蚀数据的依据比光噪更弱。',
    '社区资料之间存在不一致：巴哈姆特帖子写的常数为 1653，按帖中公式 1653 × 0.5013 × 0.8 计算约为 662.92，帖子却写 664。由 664 反推的基础值约为 1654.38–1656.88，不包含 1653。本站计算不使用 1653。该帖没有给出 2 层及以上的计算示例。',
  ],
  'effect.electro-flare': [
    '电磁各层数值取自社区计算器源码的减伤前基础值，并与粉丝 wiki 电磁效应页在相同条件下的显示伤害逐层对照；两者最大相对差为 0.0484%。两个社区来源的上游是否相互独立，尚未完全核实。',
    '同一粉丝 wiki 的伤害计算式页把电磁系数写为 1，所得数值与上述两处相差约 39.9%，属于同一站点内部的不一致。本站不采用该系数。',
  ],
};

export function stackNotes(effect: EffectRecord): string[] {
  const range = stacksRangeText(effect);
  if (effect.id === 'effect.aero-erosion') {
    return [
      `风蚀当前仅收录 90 级下 ${range} 层的数值，收录范围不代表风蚀的基础上限。风蚀的基础上限尚未确认。`,
      '已确认的技能效果：漂泊者·气动延奏「流风回响」可将风蚀效应层数上限增加 3 层，不可叠加；卡提希娅二链「听风潮斩断利刃」可将上限再提升 3 层。本站不会根据这些技能自动改变层数，也不会补充未收录层数的数值。',
    ];
  }
  if (effect.id === 'effect.electro-flare') {
    return [
      `${effect.name}当前仅收录 90 级下 ${range} 层的基础值。其他层数没有收录，系统不会插值推算。`,
      '电磁 11–16 层、电磁爆发以及其他角色等级的数值暂未收录。',
    ];
  }
  return [`${effect.name}当前仅收录 90 级下 ${range} 层的基础值。其他层数没有收录，系统不会插值推算。`];
}

export function stackRangeHint(effect: EffectRecord): string {
  const range = stacksRangeText(effect);
  const base = `${effect.name}已录 ${range} 层，仅收录 90 级基础值。`;
  return effect.id === 'effect.aero-erosion' ? `${base}已录范围不代表风蚀的基础上限。` : base;
}

export function stacksMissingMessage(step: number, effect: EffectRecord, stacks: number | undefined): string {
  const range = stacksRangeText(effect);
  if (stacks === undefined) {
    return `第 ${step} 步：尚未选择「${effect.name}」的层数。未收录该层数基础值，系统不会插值推算。请选择已录层数（${range} 层）。`;
  }
  return `第 ${step} 步：「${effect.name}」未收录 ${stacks} 层的基础值，系统不会插值推算。请改选已录层数（${range} 层）。`;
}

export function levelMissingMessage(step: number, effect: EffectRecord, level: number): string {
  return `第 ${step} 步：「${effect.name}」未收录主力角色 ${level} 级的基础值，系统不会插值推算。当前仅收录 90 级，请将主力角色等级改为 90 级，或移除此效应步骤。`;
}

export function effectOfStep(data: GameData, action: Action): EffectRecord | undefined {
  if (action.effectId === undefined) return undefined;
  const effect = getCatalogued(data.effects, action.effectId);
  return effect?.mechanism === 'effect' ? effect : undefined;
}

/** Switch a step to an effect action: drop skillId / hitLabel, leave stacks empty. */
export function toEffectAction(action: Action, effectId: string): Action {
  const next: Action = { ...action, effectId };
  delete next.skillId;
  delete next.hitLabel;
  delete next.stacks;
  return next;
}

/** Switch an effect step back to a character skill: drop effectId / stacks. */
export function toSkillAction(action: Action, skillId: string, hitLabel: string | undefined): Action {
  const next: Action = { ...action, skillId };
  delete next.effectId;
  delete next.stacks;
  if (hitLabel === undefined) delete next.hitLabel;
  else next.hitLabel = hitLabel;
  return next;
}

/** Change the effect, keeping the stored stack count as is. */
export function withEffectId(action: Action, effectId: string): Action {
  const next: Action = { ...action, effectId };
  delete next.skillId;
  delete next.hitLabel;
  return next;
}

export function withStacks(action: Action, stacks: number | undefined): Action {
  const next: Action = { ...action };
  if (stacks === undefined) delete next.stacks;
  else next.stacks = stacks;
  return next;
}

/** A new effect step with no stack count chosen. */
export function newEffectAction(id: string, effectId: string, skillLevel: number): Action {
  return { id, effectId, skillLevel };
}
