// Modifier collection and base-value resolution for the Wuthering Waves plugin.

import { getCatalogued } from '../../catalog';
import { applyConvert, sumAdd } from '../../engine/modifiers';
import type { Issue } from '../../engine/types';
import { lookupInterpolated, lookupSparse } from '../../schema/sparse';
import type {
  CalcInput,
  CharacterRecord,
  EchoInstance,
  EffectRecord,
  GameData,
  Modifier,
  PartyMember,
  Provenance,
  RotationStep,
  SkillRecord,
  TagExpr,
} from '../../schema/types';
import { formatHarmonyAmpWarning } from './alerts';
import { concertoFinalBonus, panelStat, critStats } from './formulas';
import { hackPolicyIssues, hengxiePolicyIssues, hengxieVoidModifiers, offsetVoidModifiers, resolveHengxieSwitches } from './mechanisms';

/** Stat keys users may type for echo and weapon stats. */
const FIXED_STAT_TARGETS: Record<string, string> = {
  atkPct: 'stat.atkPct',
  atkFlat: 'stat.atkFlat',
  hpPct: 'stat.hpPct',
  hpFlat: 'stat.hpFlat',
  defPct: 'stat.defPct',
  defFlat: 'stat.defFlat',
  critRate: 'stat.critRate',
  critDmg: 'stat.critDmg',
  // Recorded so that real panels can be entered without warnings; no zone reads them.
  energyRegen: 'stat.energyRegen',
  healingBonus: 'stat.healingBonus',
};

/** Policy key prefix for per-calculation stack counts: `stacks:<modifier id>` = integer. */
export const STACKS_POLICY_PREFIX = 'stacks:';

/**
 * Apply `stacks:<id>` policies: a modifier with `stacks` gets the given count as its
 * default (the engine still clamps it to `stacks.max`). Data records are not changed.
 */
export function applyStackPolicies(mods: Modifier[], policies: CalcInput['policies']): Modifier[] {
  if (!policies) return mods;
  return mods.map((m) => {
    const v = policies[`${STACKS_POLICY_PREFIX}${m.id}`];
    if (!m.stacks || typeof v !== 'number') return m;
    return { ...m, stacks: { max: m.stacks.max, default: v } };
  });
}

const DERIVED_PROVENANCE: Provenance = {
  sources: [{ kind: 'ingame', accessedAt: '2026-11-28', locator: 'user input' }],
  gameVersion: 'user input',
  schemaVersion: 1,
  enteredAt: '2026-11-28',
  status: 'draft',
  confidence: 'primary',
};

/**
 * Turn a typed stat into a modifier. `bonus:<tag>` is a damage bonus that applies to
 * actions carrying <tag>; `bonus:all` applies to every action.
 */
export function statModifier(id: string, label: string, stat: string, value: number): Modifier | undefined {
  const fixed = FIXED_STAT_TARGETS[stat];
  const base = { id, label, op: 'add' as const, value, provenance: DERIVED_PROVENANCE };
  if (fixed) return { ...base, target: fixed, appliesTo: 'always' };
  if (stat.startsWith('bonus:')) {
    const tag = stat.slice('bonus:'.length);
    const appliesTo: TagExpr = tag === 'all' ? 'always' : { any: [tag] };
    return { ...base, target: 'zone.bonus', appliesTo };
  }
  return undefined;
}

export function isKnownStat(stat: string): boolean {
  return stat in FIXED_STAT_TARGETS || stat.startsWith('bonus:');
}

function echoModifiers(memberKey: string, echo: EchoInstance, index: number): Modifier[] {
  const out: Modifier[] = [];
  for (const [i, s] of echo.mainStats.entries()) {
    const m = statModifier(`${memberKey}.echo${index}.main${i}`, `声骸主词条 ${s.stat}`, s.stat, s.value);
    if (m) out.push(m);
  }
  for (const [i, s] of echo.subStats.entries()) {
    const m = statModifier(`${memberKey}.echo${index}.sub${i}`, `声骸副词条 ${s.stat}`, s.stat, s.value);
    if (m) out.push(m);
  }
  return out;
}

function collectMember(member: PartyMember, memberKey: string, data: GameData): Modifier[] {
  const out: Modifier[] = [];
  const character = getCatalogued(data.characters, member.characterId);
  if (character) {
    out.push(...character.passives);
    for (const node of character.chain) {
      if (node.index > member.chain) continue;
      out.push(...node.effects);
      for (const [j, c] of node.mvChanges.entries()) {
        const appliesTo: TagExpr = {
          all: [`skill:${c.skillId}`, ...(c.hitLabel !== undefined ? [`hit:${c.hitLabel}`] : [])],
        };
        out.push({
          id: `${character.id}.chain${node.index}.mv${j}`,
          label: `共鸣链 ${node.index} 倍率${c.kind === 'additive' ? '增加' : '提升'}`,
          target: c.kind === 'additive' ? 'mv.add' : 'mv.mul',
          op: 'add',
          value: c.value,
          appliesTo,
          provenance: node.provenance,
        });
      }
    }
  }

  const weapon = getCatalogued(data.weapons, member.weaponId);
  if (weapon) {
    for (const p of weapon.passive) if (p.rank === member.refine) out.push(...p.effects);
    const sub = lookupInterpolated(weapon.subStat.value, member.weaponLevel);
    if (sub !== undefined) {
      const m = statModifier(`${memberKey}.weapon.sub`, `武器副词条 ${weapon.subStat.stat}`, weapon.subStat.stat, sub.value);
      if (m) out.push(m);
    }
  }

  // Set bonuses: same-named echoes count once (F22). Every threshold <= count applies.
  const namesBySet = new Map<string, Set<string>>();
  for (const e of member.echoes) {
    const names = namesBySet.get(e.setId) ?? new Set<string>();
    names.add(e.echoName);
    namesBySet.set(e.setId, names);
  }
  for (const [setId, names] of namesBySet) {
    const set = getCatalogued(data.echoSets, setId);
    if (!set) continue;
    for (const [threshold, effects] of Object.entries(set.pieces)) {
      if (Number(threshold) <= names.size) out.push(...effects);
    }
  }
  for (const [i, echo] of member.echoes.entries()) out.push(...echoModifiers(memberKey, echo, i));
  return out;
}

export function collectWuwaModifiers(input: CalcInput, data: GameData): Modifier[] {
  const out = collectMember(input.main, 'main', data);
  // Teammates only contribute modifiers that have a UI toggle (explicit team buffs).
  for (const [i, t] of input.teammates.entries()) {
    out.push(...collectMember(t, `mate${i}`, data).filter((m) => m.toggle !== undefined));
  }
  const mods = applyStackPolicies(out, input.policies);
  // S6 韶光口径开关：single = 韶光只吃一次 1.45，去掉额外 mv.add 项。默认 double 不变。
  const filtered = input.policies?.s6Double === 'single'
    ? mods.filter((m) => m.id !== 'char.jinhsi.s6.shaoguang')
    : mods;
  return [
    ...appendConcertoFinal(filtered, input.policies),
    ...offsetVoidModifiers(input, data, DERIVED_PROVENANCE),
    ...hengxieVoidModifiers(input, data, DERIVED_PROVENANCE),
  ];
}

/** 两个政策都是有限数才生成修饰器；缺任一则与旧结果一致。
 * 越界告警在 validateWuwaInput（D5：上限不夹、不编阈值；负值与非有限数只告警）。
 */
function appendConcertoFinal(mods: Modifier[], policies: CalcInput['policies']): Modifier[] {
  const amp = policies?.harmonyAmp;
  const responders = policies?.harmonyResponders;
  if (typeof amp !== 'number' || !Number.isFinite(amp)) return mods;
  if (typeof responders !== 'number' || !Number.isFinite(responders)) return mods;
  return [
    ...mods,
    {
      id: 'policy.harmony.final',
      label: '集谐终伤',
      target: 'zone.final',
      op: 'add',
      value: concertoFinalBonus(amp, responders),
      appliesTo: 'always',
      provenance: DERIVED_PROVENANCE,
    },
  ];
}

function findSkill(input: CalcInput, data: GameData, step: RotationStep): { c: CharacterRecord; s: SkillRecord } | undefined {
  const c = getCatalogued(data.characters, input.main.characterId);
  const s = c?.skills.find((x) => x.id === step.action.skillId);
  return c && s ? { c, s } : undefined;
}

function findEffect(data: GameData, step: RotationStep): EffectRecord | undefined {
  const id = step.action.effectId;
  if (id === undefined || !data.effects || !Object.hasOwn(data.effects, id)) return undefined;
  return data.effects[id];
}

/** Level-keyed 1-stack base, then exact stack-count row. Missing either is NaN (no cap, no fill). */
function resolveEffectBase(input: CalcInput, data: GameData, step: RotationStep): number {
  const effect = findEffect(data, step);
  if (!effect || effect.mechanism !== 'effect') return Number.NaN;
  if (lookupInterpolated(effect.fixedBase, input.main.level) === undefined) return Number.NaN;
  const stacks = step.action.stacks;
  if (stacks === undefined) return Number.NaN;
  return effect.stackBase.points.find((p) => p.stacks === stacks)?.value ?? Number.NaN;
}


type PanelStat = 'atk' | 'hp' | 'def';

/** Panel pieces of one stat, in the same form as `wuwaBaseComponents`. Reads records, never changes them. */
function panelComponentsOf(
  input: CalcInput,
  data: GameData,
  mods: Modifier[],
  c: CharacterRecord,
  stat: PanelStat,
): { white: number; weaponBase: number; pct: number; flat: number; total: number } | undefined {
  const whiteHit = lookupInterpolated(c.baseStats[stat], input.main.level);
  if (whiteHit === undefined) return undefined;
  const white = whiteHit.value;
  let weaponBase = 0;
  if (stat === 'atk') {
    const w = getCatalogued(data.weapons, input.main.weaponId);
    const v = w ? lookupInterpolated(w.baseAtk, input.main.weaponLevel) : undefined;
    if (v === undefined) return undefined;
    weaponBase = v.value;
  }
  const pct = sumAdd(mods.filter((m) => m.target === `stat.${stat}Pct`));
  const flat = sumAdd(mods.filter((m) => m.target === `stat.${stat}Flat`));
  return { white, weaponBase, pct, flat, total: panelStat(white + weaponBase, pct, flat) };
}

const isPanelStat = (v: string | undefined): v is PanelStat => v === 'atk' || v === 'hp' || v === 'def';

/**
 * Base of a 恒谐 step under the `hengxieBase` switch.
 * unresolved: NaN (validation reports the error). atk / hp / def: that panel value,
 * ignoring the skill's own `scalesWith`, `fixedBase` and `tierBase`. fixed: the skill's `fixedBase` only.
 */
function hengxieBaseChoice(input: CalcInput): string {
  return resolveHengxieSwitches(input.policies).values.hengxieBase!;
}

function hengxieComponents(
  input: CalcInput,
  data: GameData,
  mods: Modifier[],
  c: CharacterRecord,
): { white: number; weaponBase: number; pct: number; flat: number; total: number } | undefined {
  const choice = hengxieBaseChoice(input);
  return isPanelStat(choice) ? panelComponentsOf(input, data, mods, c, choice) : undefined;
}

function resolveHengxieBase(input: CalcInput, data: GameData, mods: Modifier[], c: CharacterRecord, s: SkillRecord): number {
  const choice = hengxieBaseChoice(input);
  if (choice === 'fixed') {
    if (!s.fixedBase) return Number.NaN;
    // UNVERIFIED:F42 -- fixed base read from the skill record, only when the switch selects it.
    return lookupInterpolated(s.fixedBase, input.main.level)?.value ?? Number.NaN;
  }
  return hengxieComponents(input, data, mods, c)?.total ?? Number.NaN;
}

/** F02 (and F03 for HP / DEF scaling): the pieces the panel value is built from. */
export function wuwaBaseComponents(
  input: CalcInput,
  data: GameData,
  mods: Modifier[],
  step: RotationStep,
): { white: number; weaponBase: number; pct: number; flat: number; total: number } | undefined {
  const found = findSkill(input, data, step);
  if (!found) return undefined;
  const { c, s } = found;
  if (s.mechanism === 'hengxie') return hengxieComponents(input, data, mods, c);
  const whiteHit = lookupInterpolated(c.baseStats[s.scalesWith], input.main.level);
  if (whiteHit === undefined) return undefined;
  const white = whiteHit.value;
  let weaponBase = 0;
  if (s.scalesWith === 'atk') {
    const w = getCatalogued(data.weapons, input.main.weaponId);
    const v = w ? lookupInterpolated(w.baseAtk, input.main.weaponLevel) : undefined;
    if (v === undefined) return undefined;
    weaponBase = v.value;
  }
  // UNVERIFIED:F03 -- HP / DEF scaling is assumed to have the same form as ATK.
  const pct = sumAdd(mods.filter((m) => m.target === `stat.${s.scalesWith}Pct`));
  const flat = sumAdd(mods.filter((m) => m.target === `stat.${s.scalesWith}Flat`));
  return { white, weaponBase, pct, flat, total: panelStat(white + weaponBase, pct, flat) };
}

/** F02 (and F03 for HP / DEF scaling): panel value of the stat the skill scales with. */
export function resolveWuwaBaseStat(input: CalcInput, data: GameData, mods: Modifier[], step: RotationStep): number {
  if (step.action.effectId !== undefined) return resolveEffectBase(input, data, step);
  const found = findSkill(input, data, step);
  if (found?.s.mechanism === 'hengxie') return resolveHengxieBase(input, data, mods, found.c, found.s);
  if (found?.s.tierBase) {
    const tier = input.enemy.tier;
    if (tier === undefined) return Number.NaN;
    return found.s.tierBase.points.find((p) => p.tier === tier)?.value ?? Number.NaN;
  }
  if (found?.s.fixedBase) {
    // UNVERIFIED:F30 -- mechanism base is a level-keyed fixed value, not the panel.
    return lookupInterpolated(found.s.fixedBase, input.main.level)?.value ?? Number.NaN;
  }
  return wuwaBaseComponents(input, data, mods, step)?.total ?? Number.NaN;
}

/** Extra scalars for the base zone's decomposition in the UI. */
export function resolveWuwaStatParts(input: CalcInput, data: GameData, mods: Modifier[], step: RotationStep): Record<string, number> {
  if (step.action.effectId !== undefined) return {};
  const skill = findSkill(input, data, step)?.s;
  if (skill?.mechanism === 'hengxie') {
    const c = wuwaBaseComponents(input, data, mods, step);
    if (!c) return {};
    return { white: c.white, weaponBase: c.weaponBase, pctSum: c.pct, flatSum: c.flat };
  }
  if (skill?.fixedBase || skill?.tierBase) return {};
  const c = wuwaBaseComponents(input, data, mods, step);
  if (!c) return {};
  return { white: c.white, weaponBase: c.weaponBase, pctSum: c.pct, flatSum: c.flat };
}

/** Raw motion value: the chosen hit, or the sum of all hits when no hit label is given. */
export function resolveWuwaMotionValue(input: CalcInput, data: GameData, _mods: Modifier[], step: RotationStep): number {
  if (step.action.effectId !== undefined) {
    const effect = findEffect(data, step);
    return effect && effect.mechanism === 'effect' ? 1 : Number.NaN;
  }
  const found = findSkill(input, data, step);
  if (!found) return Number.NaN;
  const hits = step.action.hitLabel === undefined
    ? found.s.hits
    : found.s.hits.filter((h) => h.label === step.action.hitLabel);
  if (hits.length === 0) return Number.NaN;
  let total = 0;
  for (const h of hits) {
    const v = lookupSparse(h.mv, step.action.skillLevel);
    if (v === undefined) return Number.NaN;
    total += v;
  }
  return total;
}

export function validateWuwaInput(
  input: CalcInput,
  data: GameData,
  deferredEffectStackSteps?: ReadonlySet<number>,
): Issue[] {
  const issues: Issue[] = [];
  const err = (code: string, message: string) => issues.push({ level: 'error', code, message });
  const warn = (code: string, message: string) => issues.push({ level: 'warn', code, message });

  const members = [input.main, ...input.teammates];
  if (input.teammates.length > 2) err('party.size', '最多 2 名队友');
  for (const m of members) {
    if (!getCatalogued(data.characters, m.characterId)) err('character.unknown', `未知角色 ${m.characterId}`);
    if (!getCatalogued(data.weapons, m.weaponId)) err('weapon.unknown', `未知武器 ${m.weaponId}`);
    if (!Number.isInteger(m.chain) || m.chain < 0 || m.chain > 6) err('chain.range', '共鸣链应为 0–6');
    if (!Number.isInteger(m.refine) || m.refine < 1 || m.refine > 5) err('refine.range', '精炼应为 1–5');
    // F23: input check only; never enters a formula.
    const cost = m.echoes.reduce((a, e) => a + e.cost, 0);
    if (cost > 12) warn('F23', `声骸总 COST ${cost} 超过 12`);
    for (const e of m.echoes) {
      if (!getCatalogued(data.echoSets, e.setId)) warn('echo.set-unknown', `未知声骸套装 ${e.setId}`);
      for (const s of [...e.mainStats, ...e.subStats]) {
        if (!isKnownStat(s.stat)) warn('echo.stat-unknown', `未识别的词条 ${s.stat}，已忽略`);
      }
    }
  }
  if (!Number.isInteger(input.enemy.level) || input.enemy.level < 1) err('enemy.level', '敌人等级应为正整数');

  const stackPolicies = Object.entries(input.policies ?? {}).filter(([k]) => k.startsWith(STACKS_POLICY_PREFIX));
  if (stackPolicies.length > 0) {
    const collected = new Map(collectWuwaModifiers({ ...input, policies: {} }, data).map((m) => [m.id, m]));
    for (const [key, value] of stackPolicies) {
      const id = key.slice(STACKS_POLICY_PREFIX.length);
      const target = collected.get(id);
      if (typeof value !== 'number' || !Number.isInteger(value) || value < 0) {
        err('policy.stacks', `层数设定 ${id} 应为非负整数`);
      } else if (!target?.stacks) {
        warn('policy.stacks-unknown', `层数设定 ${id} 没有对应的可叠层修饰器，已忽略`);
      } else if (value > target.stacks.max) {
        warn('policy.stacks-max', `层数设定 ${id} 超过上限 ${target.stacks.max}，按上限计算`);
      }
    }
  }

  const ampPolicy = input.policies?.harmonyAmp;
  if (ampPolicy !== undefined) {
    if (typeof ampPolicy !== 'number' || !Number.isFinite(ampPolicy)) {
      const issue = formatHarmonyAmpWarning('nonfinite', { value: ampPolicy });
      warn(issue.code, issue.message);
    } else if (ampPolicy < 0) {
      const issue = formatHarmonyAmpWarning('negative', { value: ampPolicy });
      warn(issue.code, issue.message);
    }
    // 偏大变体（unusual）文案已收录，但阈值待定，告警未启用，这里不调用。
  }

  const character = getCatalogued(data.characters, input.main.characterId);
  const elementRes = character ? input.enemy.res[character.element] : undefined;
  if (character && elementRes === undefined) {
    warn('enemy.res-missing', `未填写敌人 ${character.element} 抗性，按 0 计算`);
  }

  // Interpolated base stats are estimates, not recorded values; say so once per member.
  if (character) {
    const tables = [character.baseStats.hp, character.baseStats.atk, character.baseStats.def];
    if (tables.some((t) => lookupInterpolated(t, input.main.level)?.interpolated)) {
      warn('base.interpolated', `角色 ${input.main.level} 级基础数值由已录突破点线性插值估计，不是录入值`);
    }
  }
  const mainWeapon = getCatalogued(data.weapons, input.main.weaponId);
  if (
    mainWeapon &&
    [mainWeapon.baseAtk, mainWeapon.subStat.value].some((t) => lookupInterpolated(t, input.main.weaponLevel)?.interpolated)
  ) {
    warn('weapon.interpolated', `武器 ${input.main.weaponLevel} 级数值由已录突破点线性插值估计，不是录入值`);
  }

  // P44 (2-piece combat +10%) and P54 (沐光 off-panel +20%) are mutually exclusive
  // spectro readings; a custom input that turns both on would stack to 64%.
  const SPECTRO_P44_TOGGLE = 'toggle.set.fuxing-qu-an.2pc-combat';
  const SPECTRO_P54_TOGGLE = 'toggle.jinhsi.muguang-offpanel';

  for (const [i, step] of input.rotation.steps.entries()) {
    const stepToggles = new Set(step.toggles);
    if (stepToggles.has(SPECTRO_P44_TOGGLE) && stepToggles.has(SPECTRO_P54_TOGGLE)) {
      warn(
        'spectro.preset-overlap',
        `第 ${i + 1} 步同时开启了 P44 的浮星祛暗 2 件战斗开关与 P54 的沐光离面板开关，衍射加成会叠成 64%；两套预设应二选一`,
      );
    }
    if (!Number.isInteger(step.count) || step.count < 0) err('step.count', `第 ${i + 1} 步次数应为非负整数`);
    if (step.action.effectId !== undefined) {
      const effect = findEffect(data, step);
      if (!effect || effect.mechanism !== 'effect') {
        err('effect.unknown', `第 ${i + 1} 步：未知效应 ${step.action.effectId}`);
        continue;
      }
      if (lookupInterpolated(effect.fixedBase, input.main.level) === undefined) {
        err('base.level-missing', `第 ${i + 1} 步：角色该等级超出已录突破点范围（不外推）`);
      }
      if (!deferredEffectStackSteps?.has(i)) {
        const stacks = step.action.stacks;
        const stackRow = stacks === undefined ? undefined : effect.stackBase.points.find((p) => p.stacks === stacks);
        if (stackRow === undefined) {
          err('base.stacks-missing', `第 ${i + 1} 步：该效应此层数未录入（不插值、不外推、不按已有层封顶）`);
        }
      }
      continue;
    }
    const skill = character?.skills.find((s) => s.id === step.action.skillId);
    if (!skill) {
      err('skill.unknown', `第 ${i + 1} 步：未知技能 ${step.action.skillId}`);
      continue;
    }
    if (Number.isNaN(resolveWuwaMotionValue(input, data, [], step))) {
      err('mv.level-missing', `第 ${i + 1} 步：该技能等级的倍率未录入（不插值）`);
    }
    if (skill.mechanism === 'hengxie') {
      const choice = hengxieBaseChoice(input);
      if (choice === 'unresolved') {
        // UNVERIFIED:F42 -- no base is assumed; no estimate is produced until one is chosen.
        err(
          'hengxie.base-unresolved',
          `第 ${i + 1} 步：恒谐伤害的倍率基数未核实（UNVERIFIED），未给出计算结果。恒谐相关规则未经核实。`,
        );
      } else if (choice === 'fixed' && !skill.fixedBase) {
        err('hengxie.fixed-base-missing', `第 ${i + 1} 步：恒谐倍率基数选为固定值，但该技能没有录入固定基数，未给出计算结果`);
      } else if (Number.isNaN(resolveWuwaBaseStat(input, data, [], step))) {
        err('base.level-missing', `第 ${i + 1} 步：角色或武器该等级超出已录突破点范围（不外推）`);
      }
    } else if (Number.isNaN(resolveWuwaBaseStat(input, data, [], step))) {
      if (skill.tierBase) err('base.tier-missing', `第 ${i + 1} 步：敌人档位未给出或不在技能档位表中`);
      else err('base.level-missing', `第 ${i + 1} 步：角色或武器该等级超出已录突破点范围（不外推）`);
    }
    if (skill.nameType !== skill.dmgType) {
      warn('F19', `技能「${skill.name}」按另一类型结算；默认只匹配结算类型 + 属性的增益`);
    }
  }
  issues.push(...hackPolicyIssues(input, data));
  issues.push(...hengxiePolicyIssues(input, data));
  return issues;
}

/** Panel snapshot for condition gates: base stats, crit, and energy regen. */
export function wuwaPanelSnapshot(input: CalcInput, data: GameData, mods: Modifier[]): Record<string, number> {
  const plain = mods.filter((m) => m.op !== 'convert');
  const base = panelNumbers(input, data, plain);
  if (!mods.some((m) => m.op === 'convert')) return base;
  const derived = mods.filter((m) => m.op === 'convert').map((m) => applyConvert(m, base));
  return panelNumbers(input, data, [...plain, ...derived]);
}

function panelNumbers(input: CalcInput, data: GameData, mods: Modifier[]): Record<string, number> {
  const ch = getCatalogued(data.characters, input.main.characterId);
  const out: Record<string, number> = {};
  if (!ch) return out;
  const weapon = getCatalogued(data.weapons, input.main.weaponId);
  for (const stat of ['hp', 'atk', 'def'] as const) {
    const white = lookupInterpolated(ch.baseStats[stat], input.main.level)?.value ?? 0;
    const wb = stat === 'atk' && weapon ? (lookupInterpolated(weapon.baseAtk, input.main.weaponLevel)?.value ?? 0) : 0;
    const pct = sumAdd(mods.filter((m) => m.target === `stat.${stat}Pct`));
    const flat = sumAdd(mods.filter((m) => m.target === `stat.${stat}Flat`));
    out[stat] = panelStat(white + wb, pct, flat);
  }
  out.critRate = critStats(sumAdd(mods.filter((m) => m.target === 'stat.critRate')), 0).rate;
  out.critDmg = critStats(0, sumAdd(mods.filter((m) => m.target === 'stat.critDmg'))).dmg;
  out.energyRegen = sumAdd(mods.filter((m) => m.target === 'stat.energyRegen'));
  return out;
}
