// Mechanism registry: a mechanism id maps to a zone chain. Adding a mechanism
// (e.g. 恒谐 once published) is a new entry here, not an engine branch.
// Chains reuse the direct zones where the mechanism genuinely eats them.

import { getCatalogued } from '../../catalog';
import type { Issue, ZoneCtx, ZoneDef } from '../../engine/types';
import type { CalcInput, GameData, Modifier } from '../../schema/types';
import { onePlusSum } from '../../engine/zones';
import { wuwaZones } from './zones';

const pick = (keys: string[]): ZoneDef[] => keys.map((k) => wuwaZones.find((z) => z.key === k)!);

// UNVERIFIED:F28 -- effect damage deepens through its own zone, not generic amplify.
const effectAmplify: ZoneDef = {
  key: 'effectAmplify',
  label: '效应加深区',
  order: 35,
  collect: ['zone.effectAmplify'],
  combine: { kind: 'onePlusSum' },
  sourceRefs: ['F28'],
};

// UNVERIFIED:F29 -- 偏谐 damage increase driven by 谐度破坏增幅.
const harmony: ZoneDef = {
  key: 'harmony',
  label: '谐度增幅区',
  order: 36,
  collect: ['zone.harmony'],
  combine: { kind: 'onePlusSum' },
  sourceRefs: ['F29'],
};

// ---------------------------------------------------------------------------
// 骇破 (hack) chain. Algorithm only: no base values live in `data/` (decision D3).
// The evidence for most of the settlement rules is missing or single-source, so
// every open question is an explicit policy switch (see HACK_SWITCHES). Defaults
// reproduce the 偏谐 (`resonance`) chain, plus two zones that stay at 1 until a
// modifier feeds them. No shipped record uses the `hack` mechanism, so none of the
// existing numbers can move.
// ---------------------------------------------------------------------------

export interface HackSwitchDef {
  key: string;
  /** Allowed values; the first one is not necessarily the default. */
  options: readonly string[];
  /** D22 keeps the existing default and leaves it unverified. Chosen so that existing results stay identical. */
  default: string;
  /** UNVERIFIED id of the assumption behind the switch. */
  ref: string;
  label: string;
}

// UNVERIFIED:F33 -- D22 keeps default off; documented as unverified. No v0.1 control-deck UI (v0.2).
// UNVERIFIED:F34 -- D22 keeps default off; documented as unverified. No v0.1 control-deck UI (v0.2).
// UNVERIFIED:F35 -- D22 keeps default off; documented as unverified. No v0.1 control-deck UI (v0.2).
// UNVERIFIED:F36 -- D22 keeps default on; documented as unverified. No v0.1 control-deck UI (v0.2).
// UNVERIFIED:F37 -- D22 keeps default on; documented as unverified. No v0.1 control-deck UI (v0.2).
// UNVERIFIED:F38 -- D22 keeps default on; documented as unverified. No v0.1 control-deck UI (v0.2).
// UNVERIFIED:F39 -- D22 (21:40) default warn; documented as unverified. Result note when a hack step is present; no switch UI.
// UNVERIFIED:F40 -- D22 keeps defaults add / sameZone; documented as unverified. No v0.1 control-deck UI (v0.2).
export const HACK_SWITCHES: readonly HackSwitchDef[] = [
  { key: 'hackCanCrit', options: ['off', 'on'], default: 'off', ref: 'F33', label: '骇破伤害是否参与暴击' },
  { key: 'hackEatsAmplify', options: ['off', 'on'], default: 'off', ref: 'F34', label: '骇破伤害是否吃加深区与易伤区' },
  { key: 'hackEatsBonus', options: ['off', 'on'], default: 'off', ref: 'F35', label: '骇破伤害是否吃加成区' },
  { key: 'hackEatsDef', options: ['on', 'off'], default: 'on', ref: 'F36', label: '骇破伤害是否吃防御区' },
  { key: 'hackEatsRes', options: ['on', 'off'], default: 'on', ref: 'F37', label: '骇破伤害是否吃抗性区' },
  { key: 'hackEatsHarmony', options: ['on', 'off'], default: 'on', ref: 'F38', label: '骇破伤害是否吃谐度增幅区' },
  { key: 'offsetExclusivity', options: ['coexist', 'warn', 'keepHack', 'keepResonance'], default: 'warn', ref: 'F39', label: '骇破与震谐偏移的互斥处理' },
  { key: 'hackBoostStacking', options: ['add', 'multiply'], default: 'add', ref: 'F40', label: '倍率提升区内的叠加方式' },
  { key: 'hackBoostCombine', options: ['sameZone', 'separateZone'], default: 'sameZone', ref: 'F40', label: '通用与技能专属倍率提升是否同区' },
];

export type HackSwitches = Record<string, string>;

/** Resolve the switches; an unknown value falls back to the default and is reported. */
export function resolveHackSwitches(policies: CalcInput['policies']): { values: HackSwitches; invalid: string[] } {
  const values: HackSwitches = {};
  const invalid: string[] = [];
  for (const def of HACK_SWITCHES) {
    const raw = policies?.[def.key];
    if (raw === undefined) values[def.key] = def.default;
    else if (typeof raw === 'string' && def.options.includes(raw)) values[def.key] = raw;
    else {
      values[def.key] = def.default;
      invalid.push(def.key);
    }
  }
  return { values, invalid };
}

// UNVERIFIED:F31 -- 骇破伤害倍率提升: its own zone right after the motion value, scoped to the hack chain.
// UNVERIFIED:F40 -- how the generic boost and a skill-specific boost combine, and whether entries add or multiply, is not documented.
function hackBoostZones(sw: HackSwitches): ZoneDef[] {
  const same = sw.hackBoostCombine === 'sameZone';
  const combine = sw.hackBoostStacking === 'multiply' ? ({ kind: 'product' } as const) : ({ kind: 'onePlusSum' } as const);
  const zones: ZoneDef[] = [
    {
      key: 'hackMvBoost',
      label: '骇破倍率提升区',
      order: 25,
      collect: same ? ['zone.hackMvBoost', 'zone.hackSkillBoost'] : ['zone.hackMvBoost'],
      combine,
      sourceRefs: ['F31', 'F40'],
    },
  ];
  if (!same) {
    zones.push({
      key: 'hackSkillBoost',
      label: '骇破专属倍率提升区',
      order: 26,
      collect: ['zone.hackSkillBoost'],
      combine,
      sourceRefs: ['F31', 'F40'],
    });
  }
  return zones;
}

// UNVERIFIED:F32 -- a hack-only 增伤 channel (e.g. "目标受到的骇破伤害提升"); kept apart from generic 加深/易伤.
const hackVuln: ZoneDef = {
  key: 'hackVuln',
  label: '骇破增伤区',
  order: 37,
  collect: ['zone.hackVuln'],
  combine: { kind: 'onePlusSum' },
  sourceRefs: ['F32'],
};

// UNVERIFIED:F39 -- one offset type per target; the loser's damage is dropped for the whole rotation (coarse, no timeline).
const offsetVoid: ZoneDef = {
  key: 'offsetVoid',
  label: '偏移互斥区',
  order: 95,
  collect: ['zone.offsetVoid'],
  combine: {
    kind: 'custom',
    fn: (ctx: ZoneCtx) => {
      if (ctx.mods.length > 0) ctx.warn('F39', '偏移互斥开关：该步骤属于被覆盖的偏移类型，伤害按 0 计算（粗略口径，无时间轴）');
      return onePlusSum(ctx.mods);
    },
  },
  sourceRefs: ['F39'],
};

const voidsOffset = (sw: HackSwitches) => sw.offsetExclusivity === 'keepHack' || sw.offsetExclusivity === 'keepResonance';

// UNVERIFIED:F33 -- whether hack damage can crit (switch hackCanCrit; default off, like the 偏谐 chain).
// UNVERIFIED:F34 -- whether hack damage eats the generic 加深 and 易伤 zones (switch hackEatsAmplify; default off).
// UNVERIFIED:F35 -- whether hack damage eats the 加成 zone (switch hackEatsBonus; default off).
// UNVERIFIED:F36 -- whether hack damage eats the defence zone (switch hackEatsDef; default on).
// UNVERIFIED:F37 -- whether hack damage eats the resistance zone (switch hackEatsRes; default on).
// UNVERIFIED:F38 -- whether hack damage eats the 谐度增幅 zone (switch hackEatsHarmony; default on).
export function hackChain(sw: HackSwitches): ZoneDef[] {
  const keys = ['base', 'mv'];
  if (sw.hackEatsAmplify === 'on') keys.push('amplify', 'vulnerable');
  if (sw.hackEatsBonus === 'on') keys.push('bonus');
  if (sw.hackCanCrit === 'on') keys.push('crit');
  if (sw.hackEatsDef === 'on') keys.push('def');
  if (sw.hackEatsRes === 'on') keys.push('res');
  keys.push('final');
  return [
    ...pick(keys),
    ...hackBoostZones(sw),
    hackVuln,
    ...(sw.hackEatsHarmony === 'on' ? [harmony] : []),
    ...(voidsOffset(sw) ? [offsetVoid] : []),
  ];
}

export const mechanismChains: Record<string, ZoneDef[]> = {
  direct: wuwaZones,
  // 效应: no crit, no panel scaling, no generic bonus/amplify.
  effect: [...pick(['base', 'mv']), effectAmplify, ...pick(['def', 'res', 'final'])],
  // 偏谐 (震谐/骇破): no crit, no generic bonus/amplify; still eats defence.
  resonance: [...pick(['base', 'mv']), harmony, ...pick(['def', 'res', 'final'])],
};


export function chainFor(mechanism: string | undefined, policies?: CalcInput['policies']): ZoneDef[] {
  if (mechanism === 'hack') return hackChain(resolveHackSwitches(policies).values);
  // Handled before the fallback: an unknown mechanism would otherwise silently use the full direct chain.
  if (mechanism === 'hengxie') return hengxieChain(resolveHengxieSwitches(policies).values);
  const sw = resolveHackSwitches(policies).values;
  if (mechanism === 'resonance' && voidsOffset(sw)) return [...mechanismChains.resonance!, offsetVoid];
  const key = mechanism ?? 'direct';
  return Object.hasOwn(mechanismChains, key) ? mechanismChains[key]! : wuwaZones;
}

/** Skill ids of the rotation, grouped by the offset-type mechanisms that can overwrite each other. */
export function rotationOffsetSkills(input: CalcInput, data: GameData): { hack: string[]; resonance: string[] } {
  const out = { hack: new Set<string>(), resonance: new Set<string>() };
  const skills = getCatalogued(data.characters, input.main.characterId)?.skills ?? [];
  for (const step of input.rotation.steps) {
    const skillId = step.action.skillId;
    if (skillId === undefined) continue;
    const mech = skills.find((s) => s.id === skillId)?.mechanism;
    if (mech === 'hack') out.hack.add(skillId);
    else if (mech === 'resonance') out.resonance.add(skillId);
  }
  return { hack: [...out.hack], resonance: [...out.resonance] };
}

/** Input-level issues of the 骇破 switches: bad values and a mixed-offset rotation. */
export function hackPolicyIssues(input: CalcInput, data: GameData): Issue[] {
  const issues: Issue[] = [];
  const { values, invalid } = resolveHackSwitches(input.policies);
  for (const key of invalid) issues.push({ level: 'warn', code: 'hack.policy-invalid', message: `骇破开关 ${key} 的取值无效，已按默认值处理` });
  if (values.offsetExclusivity !== 'coexist') {
    const o = rotationOffsetSkills(input, data);
    if (o.hack.length > 0 && o.resonance.length > 0) {
      issues.push({
        level: 'warn',
        code: 'hack.offset-mixed',
        message:
          values.offsetExclusivity === 'warn'
            ? '同一轮转里同时有骇破与震谐伤害；若二者偏移互相覆盖，其中一类不会触发。本提示只是提醒，不改计算结果。'
            : '同一轮转里同时有骇破与震谐伤害，按偏移互斥开关丢弃其中一类的伤害',
      });
    }
  }
  return issues;
}

/** Zero-out modifiers for the losing offset type (only when a switch asks for it and both types occur). */
export function offsetVoidModifiers(input: CalcInput, data: GameData, provenance: Modifier['provenance']): Modifier[] {
  const mode = resolveHackSwitches(input.policies).values.offsetExclusivity;
  if (mode !== 'keepHack' && mode !== 'keepResonance') return [];
  const o = rotationOffsetSkills(input, data);
  if (o.hack.length === 0 || o.resonance.length === 0) return [];
  const losers = mode === 'keepHack' ? o.resonance : o.hack;
  return losers.map((skillId) => ({
    id: `policy.offsetVoid.${skillId}`,
    label: '偏移互斥：被覆盖的偏移类型',
    target: 'zone.offsetVoid',
    op: 'set' as const,
    value: 0,
    appliesTo: { any: [`skill:${skillId}`] },
    provenance,
  }));
}

// ---------------------------------------------------------------------------
// 恒谐 (hengxie) chain.
// Officially confirmed: 恒谐 damage ignores 100% of enemy defence, and one enemy
// can carry only one offset at a time. Everything else about the settlement is
// unpublished, so each open question is a policy switch (HENGXIE_SWITCHES) whose
// default makes as few assumptions as possible. The chain never contains the
// defence zone: ignoring defence is done by leaving the zone out, not by feeding
// an "ignore = 1" modifier, which under the additive strategy and a negative
// defence reduction would leave the defence multiplier below 1.
// ---------------------------------------------------------------------------

export interface HengxieSwitchDef {
  key: string;
  options: readonly string[];
  default: string;
  /** UNVERIFIED id of the assumption behind the switch. */
  ref: string;
  label: string;
}

// UNVERIFIED:F41 -- whether 恒谐 damage can crit (switch hengxieCanCrit; default off).
// UNVERIFIED:F42 -- which base the 恒谐 multiplier scales with (switch hengxieBase; default unresolved, no estimate).
// UNVERIFIED:F43 -- whether the raw 恒谐 multiplier is changed by mv.add / mv.mul (switch hengxieMvModifiers; default off).
// UNVERIFIED:F44 -- whether 恒谐 damage eats the generic 加成 zone (switch hengxieEatsBonus; default off).
// UNVERIFIED:F45 -- whether 恒谐 damage eats the 加深 zone (switch hengxieEatsAmplify; default off).
// UNVERIFIED:F46 -- whether 恒谐 damage eats the 易伤 zone (switch hengxieEatsVulnerable; default off).
// UNVERIFIED:F47 -- whether 恒谐 damage eats the resistance zone (switch hengxieEatsRes; default on, keeps ordinary resistance reduction).
// UNVERIFIED:F48 -- whether 恒谐 damage eats the final damage zone (switch hengxieEatsFinal; default off).
// UNVERIFIED:F49 -- whether an independent 恒谐 bonus exists and how it combines (switch hengxieIndependentBonus; default off).
// UNVERIFIED:F50 -- whether 恒谐·干涉 stacks change damage and how they stack (switch hengxieInterferenceStacking; default off).
// UNVERIFIED:F51 -- whether 恒谐·干涉 can coexist with other interference or 骇破 (switch hengxieInterferenceRelation; default warn).
export const HENGXIE_SWITCHES: readonly HengxieSwitchDef[] = [
  { key: 'hengxieCanCrit', options: ['off', 'on'], default: 'off', ref: 'F41', label: '恒谐伤害是否暴击 · 未核实' },
  { key: 'hengxieBase', options: ['unresolved', 'atk', 'hp', 'def', 'fixed'], default: 'unresolved', ref: 'F42', label: '恒谐倍率基数 · 未核实' },
  { key: 'hengxieMvModifiers', options: ['off', 'on'], default: 'off', ref: 'F43', label: '恒谐原始倍率是否受倍率加算与乘算影响 · 未核实' },
  { key: 'hengxieEatsBonus', options: ['off', 'on'], default: 'off', ref: 'F44', label: '恒谐伤害与属性加成 · 未核实' },
  { key: 'hengxieEatsAmplify', options: ['off', 'on'], default: 'off', ref: 'F45', label: '恒谐伤害与加深 · 未核实' },
  { key: 'hengxieEatsVulnerable', options: ['off', 'on'], default: 'off', ref: 'F46', label: '恒谐伤害与易伤 · 未核实' },
  { key: 'hengxieEatsRes', options: ['on', 'off'], default: 'on', ref: 'F47', label: '恒谐伤害与抗性 · 未核实' },
  { key: 'hengxieEatsFinal', options: ['off', 'on'], default: 'off', ref: 'F48', label: '恒谐伤害与最终伤害 · 未核实' },
  { key: 'hengxieIndependentBonus', options: ['off', 'separateZone', 'sameZone'], default: 'off', ref: 'F49', label: '独立恒谐加成 · 未核实' },
  { key: 'hengxieInterferenceStacking', options: ['off', 'add', 'multiply'], default: 'off', ref: 'F50', label: '恒谐·干涉叠层方式 · 未核实' },
  { key: 'hengxieInterferenceRelation', options: ['warn', 'coexist', 'dropHengxie'], default: 'warn', ref: 'F51', label: '恒谐·干涉与其他干涉及骇破的关系 · 未核实' },
];

export type HengxieSwitches = Record<string, string>;

export const HENGXIE_MECHANISM = 'hengxie';

/** Resolve the switches; a missing value takes the default, any other invalid value falls back to the default and is reported. */
export function resolveHengxieSwitches(policies: CalcInput['policies']): { values: HengxieSwitches; invalid: string[] } {
  const values: HengxieSwitches = {};
  const invalid: string[] = [];
  for (const def of HENGXIE_SWITCHES) {
    const raw = policies?.[def.key];
    if (raw === undefined) values[def.key] = def.default;
    else if (typeof raw === 'string' && def.options.includes(raw)) values[def.key] = raw;
    else {
      values[def.key] = def.default;
      invalid.push(def.key);
    }
  }
  return { values, invalid };
}

const zoneByKey = (key: string): ZoneDef => wuwaZones.find((z) => z.key === key)!;

// UNVERIFIED:F42 -- the base of 恒谐 damage is not published; the plugin resolves the chosen base, and an unchosen base is NaN.
const hengxieBase: ZoneDef = {
  key: 'base',
  label: '基础数值',
  order: 10,
  collect: ['stat.*'],
  combine: {
    kind: 'custom',
    fn: (ctx: ZoneCtx) => {
      ctx.warn('F42', '恒谐伤害的倍率基数未核实，当前按所选估算口径取基数');
      return ctx.stats.base ?? Number.NaN;
    },
  },
  format: 'number',
  sourceRefs: ['F42'],
};

// UNVERIFIED:F43 -- raw multiplier only; mv.add / mv.mul are not applied unless the switch says so.
const hengxieRawMv: ZoneDef = {
  key: 'mv',
  label: '倍率',
  order: 20,
  collect: [],
  combine: { kind: 'custom', fn: (ctx: ZoneCtx) => ctx.stats.mv ?? Number.NaN },
  sourceRefs: ['F43'],
};

// UNVERIFIED:F49 -- independent 恒谐 bonus as its own zone.
const hengxieBonusSeparate: ZoneDef = {
  key: 'hengxieBonus',
  label: '恒谐加成区',
  order: 41,
  collect: ['zone.hengxieBonus'],
  combine: { kind: 'onePlusSum' },
  sourceRefs: ['F49'],
};

// UNVERIFIED:F49 -- independent 恒谐 bonus merged into a copy of the generic 加成 zone (only when that zone is on the chain).
function hengxieBonusMerged(): ZoneDef {
  const bonus = zoneByKey('bonus');
  return { ...bonus, collect: [...bonus.collect, 'zone.hengxieBonus'], sourceRefs: [...(bonus.sourceRefs ?? []), 'F49'] };
}

// UNVERIFIED:F50 -- 恒谐·干涉 stacks; the stacking rule, cap and duration are unpublished. No stacks are generated here.
function hengxieInterferenceZone(mode: string): ZoneDef {
  return {
    key: 'hengxieInterference',
    label: '恒谐·干涉区',
    order: 42,
    collect: ['zone.hengxieInterference'],
    combine: mode === 'multiply' ? { kind: 'product' } : { kind: 'onePlusSum' },
    sourceRefs: ['F50'],
  };
}

// UNVERIFIED:F51 -- when the relation switch drops 恒谐, a set-to-0 modifier on this zone zeroes 恒谐 steps only.
const hengxieInterferenceVoid: ZoneDef = {
  key: 'hengxieInterferenceVoid',
  label: '恒谐·干涉关系区',
  order: 96,
  collect: ['zone.hengxieInterferenceVoid'],
  combine: {
    kind: 'custom',
    fn: (ctx: ZoneCtx) => (ctx.mods.some((m) => m.op === 'set' && m.value === 0) ? 0 : 1),
  },
  sourceRefs: ['F51'],
};

/**
 * Zone chain of a 恒谐 step. Always base and multiplier; never the defence zone
 * (official: 恒谐 damage ignores 100% of enemy defence). harmony, other,
 * effectAmplify and the 骇破-only zones are not added.
 */
export function hengxieChain(sw: HengxieSwitches): ZoneDef[] {
  const zones: ZoneDef[] = [hengxieBase, sw.hengxieMvModifiers === 'on' ? zoneByKey('mv') : hengxieRawMv];
  if (sw.hengxieEatsAmplify === 'on') zones.push(zoneByKey('amplify'));
  const eatsBonus = sw.hengxieEatsBonus === 'on';
  if (eatsBonus) {
    zones.push(sw.hengxieIndependentBonus === 'sameZone' ? hengxieBonusMerged() : zoneByKey('bonus'));
  }
  if (sw.hengxieIndependentBonus === 'separateZone') zones.push(hengxieBonusSeparate);
  if (sw.hengxieEatsVulnerable === 'on') zones.push(zoneByKey('vulnerable'));
  if (sw.hengxieCanCrit === 'on') zones.push(zoneByKey('crit'));
  if (sw.hengxieInterferenceStacking === 'add' || sw.hengxieInterferenceStacking === 'multiply') {
    zones.push(hengxieInterferenceZone(sw.hengxieInterferenceStacking));
  }
  if (sw.hengxieEatsRes === 'on') zones.push(zoneByKey('res'));
  if (sw.hengxieEatsFinal === 'on') zones.push(zoneByKey('final'));
  if (sw.hengxieInterferenceRelation === 'dropHengxie') zones.push(hengxieInterferenceVoid);
  return zones;
}

export type OffsetKind = string | null;

/**
 * Official rule: one enemy carries at most one offset. Applying an offset replaces
 * whatever offset the enemy had. Pure function: no state is kept and no timeline is modelled.
 * `null` means no offset.
 */
export function applyOffset(current: OffsetKind, incoming: string): { offset: string; removed: string | null } {
  if (current === null || current === incoming) return { offset: incoming, removed: null };
  return { offset: incoming, removed: current };
}

interface RotationMechanisms {
  hengxie: string[];
  hack: string[];
  resonance: string[];
}

/** Skill ids of the main character's rotation steps, grouped by mechanism. Effect-only steps are skipped. */
function rotationMechanismSkills(input: CalcInput, data: GameData): RotationMechanisms {
  const out = { hengxie: new Set<string>(), hack: new Set<string>(), resonance: new Set<string>() };
  const skills = getCatalogued(data.characters, input.main.characterId)?.skills ?? [];
  for (const step of input.rotation.steps) {
    const skillId = step.action.skillId;
    if (skillId === undefined) continue;
    const mech = skills.find((s) => s.id === skillId)?.mechanism;
    if (mech === 'hengxie') out.hengxie.add(skillId);
    else if (mech === 'hack') out.hack.add(skillId);
    else if (mech === 'resonance') out.resonance.add(skillId);
  }
  return { hengxie: [...out.hengxie], hack: [...out.hack], resonance: [...out.resonance] };
}

/** True when the main rotation contains at least one 恒谐 skill. */
export function rotationHasHengxie(input: CalcInput, data: GameData): boolean {
  return rotationMechanismSkills(input, data).hengxie.length > 0;
}

/**
 * Input-level issues of the 恒谐 switches. Nothing is reported unless the rotation
 * actually contains a 恒谐 skill, so other calculations are not affected.
 */
export function hengxiePolicyIssues(input: CalcInput, data: GameData): Issue[] {
  const issues: Issue[] = [];
  const m = rotationMechanismSkills(input, data);
  if (m.hengxie.length === 0) return issues;
  const { values, invalid } = resolveHengxieSwitches(input.policies);
  for (const key of invalid) {
    issues.push({ level: 'warn', code: 'hengxie.policy-invalid', message: `恒谐开关 ${key} 的取值无效，已按默认值处理` });
  }
  const mixedOffset = m.hack.length > 0 || m.resonance.length > 0;
  if (mixedOffset) {
    issues.push({
      level: 'warn',
      code: 'hengxie.offset-exclusive',
      message: '同一轮转里同时有恒谐与其他偏移类型的伤害。同一敌人只能被附加一种偏移，附加另一种偏移会移除当前偏移。本提示只是提醒，不改计算结果。',
    });
  }
  if (mixedOffset && values.hengxieInterferenceRelation === 'warn') {
    // UNVERIFIED:F51 -- relation between 恒谐·干涉 and other interference / 骇破 is unpublished; warn only.
    issues.push({
      level: 'warn',
      code: 'hengxie.interference-relation',
      message: '恒谐·干涉与其他干涉、骇破能否并存尚未核实（未核实）。本提示只是提醒，不改计算结果。',
    });
  }
  if (mixedOffset && values.hengxieInterferenceRelation === 'dropHengxie') {
    issues.push({
      level: 'warn',
      code: 'hengxie.interference-dropped',
      message: '按恒谐·干涉关系开关（未核实），混合轮转中的恒谐伤害按 0 计算。',
    });
  }
  if (values.hengxieIndependentBonus === 'sameZone' && values.hengxieEatsBonus !== 'on') {
    issues.push({
      level: 'warn',
      code: 'hengxie.independent-bonus-skipped',
      message: '独立恒谐加成设为并入加成区，但恒谐伤害当前不计入加成区，因此独立恒谐加成未计入（未核实）。',
    });
  }
  return issues;
}

/** Zero-out modifiers for 恒谐 steps, only when the relation switch asks for it and the rotation is mixed. */
export function hengxieVoidModifiers(input: CalcInput, data: GameData, provenance: Modifier['provenance']): Modifier[] {
  if (resolveHengxieSwitches(input.policies).values.hengxieInterferenceRelation !== 'dropHengxie') return [];
  const m = rotationMechanismSkills(input, data);
  if (m.hengxie.length === 0 || (m.hack.length === 0 && m.resonance.length === 0)) return [];
  return m.hengxie.map((skillId) => ({
    id: `policy.hengxieInterferenceVoid.${skillId}`,
    label: '恒谐·干涉关系：混合轮转中的恒谐伤害',
    target: 'zone.hengxieInterferenceVoid',
    op: 'set' as const,
    value: 0,
    appliesTo: { any: [`skill:${skillId}`] },
    provenance,
  }));
}
