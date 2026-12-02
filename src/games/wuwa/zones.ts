// Zone declaration of the plugin (plan 5.3). The engine multiplies the zones in `order`.
// F26 / F27 are ids introduced here for zones absent from plan v1.2 section 5.

import { addValue } from '../../engine/modifiers';
import { exprNumber } from '../../engine/expr';
import type { ZoneCtx, ZoneDef, ZonePart } from '../../engine/types';
import type { Modifier } from '../../schema/types';
import {
  LOW_LEVEL_DEF_BELOW,
  HIGH_RES_FROM,
  critStats,
  critZone,
  defenseCoefficient,
  defenseZone,
  motionValue,
  resistanceZone,
  type DefStrategy,
  type MvStructure,
} from './formulas';

function sumTarget(mods: readonly Modifier[], target: string): number {
  let s = 0;
  for (const m of mods) if (m.op === 'add' && m.target === target) s += addValue(m);
  return s;
}

function mvZone(ctx: ZoneCtx): number {
  const add = sumTarget(ctx.mods, 'mv.add');
  const mul = sumTarget(ctx.mods, 'mv.mul');
  const structure: MvStructure = ctx.policies.mvStructure === 'B' ? 'B' : 'A';
  if (add !== 0 && mul !== 0) {
    ctx.warn('F04', `倍率加算与乘算同时存在，当前按结构 ${structure} 计算，来源有冲突`);
  }
  return motionValue(ctx.stats.mv ?? Number.NaN, add, mul, structure);
}

function critZoneFn(ctx: ZoneCtx): number {
  const { rate, dmg, rateClamped } = critStats(
    sumTarget(ctx.mods, 'stat.critRate'),
    sumTarget(ctx.mods, 'stat.critDmg'),
  );
  if (rateClamped) ctx.warn('F08', '暴击率超出 0–100%，已截断');
  return critZone(ctx.mode, rate, dmg);
}

function critExpr(ctx: ZoneCtx): string {
  const { rate, dmg } = critStats(
    sumTarget(ctx.mods, 'stat.critRate'),
    sumTarget(ctx.mods, 'stat.critDmg'),
  );
  const bonus = exprNumber(dmg - 1);
  if (ctx.mode === 'noCrit') return '1:暴击区';
  if (ctx.mode === 'crit') return `(1 + ${bonus}:暴击伤害加成):暴击区`;
  return `(1 + ${exprNumber(rate)}:暴击率 * ${bonus}:暴击伤害加成):暴击区`;
}

function defenseZoneFn(ctx: ZoneCtx): number {
  const ignore = sumTarget(ctx.mods, 'enemy.def.ignore');
  const reduce = sumTarget(ctx.mods, 'enemy.def.reduce');
  const strategy: DefStrategy = ctx.policies.defStrategy === 'additive' ? 'additive' : 'multiplicative';
  const { k, clamped, conflict } = defenseCoefficient(ignore, reduce, strategy);
  if (clamped) ctx.warn('F12', '防御系数 k 小于 0，已限制为 0');
  if (conflict) ctx.warn('F11', '无视防御与减防同时存在，此处来源有冲突');
  if (ctx.enemy.level < LOW_LEVEL_DEF_BELOW) {
    ctx.warn('F13', '敌人等级较低，高等级防御公式可能不适用');
  }
  return defenseZone(ctx.attackerLevel, ctx.enemy.level, k);
}

function resistanceZoneFn(ctx: ZoneCtx): number {
  const base = ctx.enemy.res[ctx.action.element] ?? 0;
  const res = base - sumTarget(ctx.mods, 'enemy.res.reduce') - sumTarget(ctx.mods, 'enemy.res.ignore');
  if (res >= HIGH_RES_FROM) ctx.warn('F16', '抗性 ≥ 80% 段的公式未核实');
  return resistanceZone(res);
}

function baseZoneFn(ctx: ZoneCtx): number {
  if (ctx.action.mechanism && ctx.action.mechanism !== 'direct') {
    ctx.warn('F30', '机制固定基数来源未核实，按已录等级表估算');
  }
  return ctx.stats.base ?? Number.NaN;
}

function baseParts(ctx: ZoneCtx): ZonePart[] {
  const white = ctx.stats.white;
  if (white === undefined) return []; // mechanism base has no panel decomposition
  const weaponBase = ctx.stats.weaponBase ?? 0;
  const pct = ctx.stats.pctSum ?? 0;
  const flat = ctx.stats.flatSum ?? 0;
  return [
    { label: '角色白值', value: white },
    { label: '武器白值', value: weaponBase },
    { label: '百分比增量', value: (white + weaponBase) * pct },
    { label: '固定值增量', value: flat },
  ];
}

function mvParts(ctx: ZoneCtx): ZonePart[] {
  const raw = ctx.stats.mv ?? 0;
  const add = sumTarget(ctx.mods, 'mv.add');
  const mul = sumTarget(ctx.mods, 'mv.mul');
  const structure: MvStructure = ctx.policies.mvStructure === 'B' ? 'B' : 'A';
  return structure === 'B'
    ? [
        { label: '原始倍率（含乘算）', value: raw * (1 + mul) },
        { label: '加算部分', value: add },
      ]
    : [
        { label: '原始倍率（含乘算）', value: raw * (1 + mul) },
        { label: '加算部分（含乘算）', value: add * (1 + mul) },
      ];
}

export const wuwaZones: ZoneDef[] = [
  {
    key: 'base',
    label: '基础数值',
    order: 10,
    collect: ['stat.*'],
    // F02 / F03: the plugin pre-computes the panel value (resolveBaseStat).
    combine: { kind: 'custom', fn: baseZoneFn },
    parts: baseParts,
    format: 'number',
    sourceRefs: ['F02', 'F03'],
  },
  { key: 'mv', label: '倍率', order: 20, collect: ['mv.add', 'mv.mul'], combine: { kind: 'custom', fn: mvZone }, parts: mvParts, sourceRefs: ['F04'] },
  { key: 'amplify', label: '加深区', order: 30, collect: ['zone.amplify'], combine: { kind: 'onePlusSum' }, sourceRefs: ['F07', 'F25'] },
  { key: 'bonus', label: '加成区', order: 40, collect: ['zone.bonus'], combine: { kind: 'onePlusSum' }, sourceRefs: ['F06'] },
  {
    key: 'vulnerable',
    label: '易伤区',
    order: 45,
    collect: ['zone.vulnerable'],
    // UNVERIFIED:F26 -- target damage-taken increase; stacking within the zone is assumed additive.
    combine: { kind: 'onePlusSum' },
    sourceRefs: ['F26'],
  },
  {
    key: 'crit',
    label: '暴击区',
    order: 50,
    collect: ['stat.critRate', 'stat.critDmg'],
    combine: { kind: 'custom', fn: critZoneFn },
    expr: critExpr,
    sourceRefs: ['F08'],
  },
  {
    key: 'other',
    label: '其他乘区',
    order: 60,
    collect: ['zone.other.*'],
    // UNVERIFIED:F09 -- user-filled zone; same-group entries add, different groups multiply.
    combine: { kind: 'product' },
    sourceRefs: ['F09'],
  },
  {
    key: 'def',
    label: '防御区',
    order: 70,
    collect: ['enemy.def.*'],
    combine: { kind: 'custom', fn: defenseZoneFn },
    sourceRefs: ['F10', 'F11', 'F13', 'F17'],
  },
  {
    key: 'res',
    label: '抗性区',
    order: 80,
    collect: ['enemy.res.*'],
    combine: { kind: 'custom', fn: resistanceZoneFn },
    sourceRefs: ['F14', 'F15', 'F16'],
  },
  {
    key: 'final',
    label: '最终伤害区',
    order: 90,
    collect: ['zone.final'],
    // UNVERIFIED:F27 -- final damage increase, applied after every other zone; stacking assumed additive.
    combine: { kind: 'onePlusSum' },
    sourceRefs: ['F27'],
  },
];
