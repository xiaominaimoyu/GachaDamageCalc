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
