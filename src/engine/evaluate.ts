import { getCatalogued } from '../catalog';
import type { CalcInput, GameData, Id, Modifier, RotationStep } from '../schema/types';
import { applyConvert, stackCount } from './modifiers';
import { CONVERT_PER_FLOOR, isConvertPerAllowed } from '../schema/limits';
import { matchTags, matchTarget } from './tags';
import { conditionReason, matchConditions } from './conditions';
import {
  CONDITION_DEPTH_WARN_AT,
  CONDITION_MAX_PASSES,
  diagnoseConditionChain,
} from './conditionChain';
import type { ActiveState } from './conditionChain';
import { formatConditionCycleWarning, formatConditionDepthWarning } from './conditionChainCopy';
import { defaultZoneExpr } from './expr';
import { combineZone } from './zones';
import type {
  CalcMode,
  CalcResult,
  DamageTriple,
  EvaluateOptions,
  GamePlugin,
  Issue,
  ResolvedAction,
  StepResult,
  ZoneCtx,
  ZoneDef,
  ZoneResult,
} from './types';

const MODES: CalcMode[] = ['noCrit', 'crit', 'expected'];

function emptyResult(issues: Issue[]): CalcResult {
  return {
    ok: false,
    steps: [],
    totalNoCrit: 0,
    totalCrit: 0,
    totalExpected: 0,
    warnings: issues.filter((i) => i.level === 'warn').map((i) => `${i.code}: ${i.message}`),
    issues,
  };
}

function hasError(issues: Issue[]): boolean {
  return issues.some((i) => i.level === 'error');
}

function resolveEffectAction(data: GameData, step: RotationStep): ResolvedAction | undefined {
  const effectId = step.action.effectId;
  if (effectId === undefined) return undefined;
  const effect = data.effects && Object.hasOwn(data.effects, effectId) ? data.effects[effectId] : undefined;
  if (!effect || effect.mechanism !== 'effect') return undefined;
  const tags = new Set<string>();
  tags.add(`element:${effect.element}`);
  tags.add(`effect:${effect.id}`);
  if (step.action.hitLabel !== undefined) tags.add(`hit:${step.action.hitLabel}`);
  for (const t of step.action.extraTags ?? []) tags.add(t);
  return {
    skillId: step.action.skillId ?? effect.id,
    hitLabel: step.action.hitLabel,
    element: effect.element,
    dmgType: 'effect',
    nameType: 'effect',
    skillLevel: step.action.skillLevel,
    mechanism: 'effect',
    effectId: effect.id,
    stacks: step.action.stacks,
    tags: [...tags],
  };
}

function pushNonFinite(issues: Issue[], message: string): void {
  if (issues.some((i) => i.code === 'engine.non-finite' && i.message === message)) return;
  issues.push({ level: 'error', code: 'engine.non-finite', message });
}

function resolveAction(
  data: GameData,
  input: CalcInput,
  step: RotationStep,
  options: EvaluateOptions,
): ResolvedAction | undefined {
  if (step.action.effectId !== undefined) return resolveEffectAction(data, step);

  const character = getCatalogued(data.characters, input.main.characterId);
  const skill = character?.skills.find((s) => s.id === step.action.skillId);
  if (!character || !skill) return undefined;

  const tags = new Set<string>(skill.tags);
  tags.add(skill.dmgType);
  tags.add(`element:${character.element}`);
  tags.add(`skill:${skill.id}`);
  if (step.action.hitLabel !== undefined) tags.add(`hit:${step.action.hitLabel}`);
  for (const t of step.action.extraTags ?? []) tags.add(t);
  // UNVERIFIED:F19 -- by default only dmgType + element are matched; matching the UI name
  // type as well is an opt-in switch, to be decided by in-game case CC-11.
  if (options.matchNameType === true) tags.add(skill.nameType);

  return {
    skillId: skill.id,
    hitLabel: step.action.hitLabel,
    element: character.element,
    dmgType: skill.dmgType,
    nameType: skill.nameType,
    skillLevel: step.action.skillLevel,
    mechanism: skill.mechanism,
    tags: [...tags],
  };
}

function isActive(m: Modifier, step: RotationStep, tags: ReadonlySet<string>): boolean {
  if (m.toggle !== undefined && !step.toggles.includes(m.toggle)) return false;
  return matchTags(m.appliesTo, tags);
}

function zoneMods(zone: ZoneDef, mods: readonly Modifier[]): Modifier[] {
  return mods.filter((m) => zone.collect.some((p) => matchTarget(p, m.target)));
}

/**
 * Evaluate a rotation. Pipeline per step: pick the zone chain for the action
 * (`zonesFor`, else `zones`) -> collect modifiers -> filter by toggle and tags ->
 * resolve base value and motion value (plugin) -> combine every zone in `order`
 * -> multiply. Rotation damage = sum(single use x count).
 */
export function evaluate(
  plugin: GamePlugin,
  data: GameData,
  input: CalcInput,
  options: EvaluateOptions = {},
): CalcResult {
  const issues: Issue[] = [...plugin.validate(input, data)];
  if (hasError(issues)) return emptyResult(issues);
  const flagNonFinite = (message: string) => pushNonFinite(issues, message);

  const defaultZones = [...plugin.zones].sort((a, b) => a.order - b.order);
  const policies = input.policies ?? {};
  const candidates: Modifier[] = [
    ...plugin.collectModifiers(input, data),
    ...input.customModifiers,
    ...(input.enemy.extra ?? []),
  ];

  const steps: StepResult[] = [];
  let totalNoCrit = 0;
  let totalCrit = 0;
  let totalExpected = 0;

  for (const [stepIndex, step] of input.rotation.steps.entries()) {
    const action = resolveAction(data, input, step, options);
    if (!action) {
      if (step.action.effectId !== undefined) {
        issues.push({
          level: 'error',
          code: 'engine.effect-not-found',
          message: `step ${stepIndex}: effect "${step.action.effectId}" not found`,
        });
      } else {
        issues.push({
          level: 'error',
          code: 'engine.skill-not-found',
          message: `step ${stepIndex}: skill "${step.action.skillId}" not found for the main character`,
        });
      }
      return emptyResult(issues);
    }

    const zones = plugin.zonesFor
      ? [...(plugin.zonesFor(action, input) ?? plugin.zones)].sort((a, b) => a.order - b.order)
      : defaultZones;

    const tagSet = new Set(action.tags);
    const byTags = [...candidates, ...(step.tempModifiers ?? [])].filter((m) =>
      isActive(m, step, tagSet),
    );

    const warnings = new Set<string>();
    const warnCodes = new Set<string>();
    const warn = (code: string, message: string) => {
      warnings.add(`${code}: ${message}`);
      warnCodes.add(code);
    };
    const noWarn = () => {};

    // Conditions read a panel that the modifiers themselves change, so iterate:
    // snapshot -> gate -> snapshot, at most CONDITION_MAX_PASSES passes.
    const party = [input.main, ...input.teammates].map((m) => ({
      characterId: m.characterId,
      element: getCatalogued(data.characters, m.characterId)?.element ?? '',
    }));
    const stacks: Record<string, number> = Object.create(null);
    for (const m of byTags) stacks[m.id] = stackCount(m);
    let active = byTags;
    let inactive: { modifierId: Id; reason: string }[] = [];
    let converged = false;
    const indexOf = (set: readonly Modifier[]): ActiveState => {
      const members = new Set(set);
      return byTags.flatMap((m, i) => (members.has(m) ? [i] : []));
    };
    // Active set after each pass, kept only to tell a too-deep chain from a loop.
    const history: ActiveState[] = [indexOf(byTags)];
    for (let pass = 0; pass < CONDITION_MAX_PASSES; pass++) {
      const panel = plugin.panelSnapshot?.(input, data, active, step) ?? {};
      const cctx = { panel, party, mode: input.main.mode, stacks };
      const next = byTags.filter((m) => matchConditions(m.condition, cctx));
      inactive = byTags
        .filter((m) => !next.includes(m))
        .map((m) => ({ modifierId: m.id, reason: conditionReason(m.condition!, cctx) }));
      const nextStacks: Record<string, number> = Object.create(null);
      for (const m of next) nextStacks[m.id] = stackCount(m);
      const same = next.length === active.length && next.every((m, i) => m === active[i]);
      active = next;
      history.push(indexOf(next));
      for (const key of Object.keys(stacks)) delete stacks[key];
      Object.assign(stacks, nextStacks);
      if (same) {
        converged = true;
        break;
      }
    }
    if (!converged) {
      // Read-only from here: the numbers keep using the last pass; only the warning is told apart.
      const advance = (state: ActiveState): ActiveState => {
        const current = state.map((i) => byTags[i]!);
        const snapStacks: Record<string, number> = Object.create(null);
        for (const m of current) snapStacks[m.id] = stackCount(m);
        const panel = plugin.panelSnapshot?.(input, data, current, step) ?? {};
        const cctx = { panel, party, mode: input.main.mode, stacks: snapStacks };
        return indexOf(byTags.filter((m) => matchConditions(m.condition, cctx)));
      };
      const diagnosis = diagnoseConditionChain(
        history,
        advance,
        byTags.map((m) => m.id),
      );
      // A loop always warns; a chain only from CONDITION_DEPTH_WARN_AT edges on, so a chain of
      // three modifiers that the third pass already settled stays silent.
      if (diagnosis.kind === 'cycle') {
        const w = formatConditionCycleWarning({ step: stepIndex + 1, cycleIds: diagnosis.cycleIds });
        warn(w.code, w.message);
      } else if (diagnosis.depth >= CONDITION_DEPTH_WARN_AT) {
        const w = formatConditionDepthWarning({
          step: stepIndex + 1,
          depth: diagnosis.depth,
          chainIds: diagnosis.chainIds,
          exceededLimit: diagnosis.exceededLimit,
        });
        warn(w.code, w.message);
      }
    }

    if (active.some((m) => m.op === 'convert')) {
      const sourceMods = active.filter((m) => m.op !== 'convert');
      const sourcePanel = plugin.panelSnapshot?.(input, data, sourceMods, step) ?? {};
      for (const m of active) {
        if (m.op === 'convert' && m.convert && !Object.hasOwn(sourcePanel, m.convert.stat)) {
          warn('convert.stat-unknown', `转化来源 ${m.convert.stat} 不在面板快照中，按 0 计算`);
        }
        if (m.op === 'convert' && m.convert && !isConvertPerAllowed(m.convert.per)) {
          warn('convert.per-below-floor', `转化 ${m.id} 的 per=${m.convert.per} 低于下限 ${CONVERT_PER_FLOOR}，按 0 计算`);
        }
      }
      active = active.map((m) => applyConvert(m, sourcePanel));
    }

    const stats: Record<string, number> = {
      base: plugin.resolveBaseStat(input, data, active, step),
      mv: plugin.resolveMotionValue(input, data, active, step),
      ...(plugin.resolveStatParts?.(input, data, active, step) ?? {}),
    };

    const makeCtx = (zone: ZoneDef, mode: CalcMode, w: ZoneCtx['warn']): ZoneCtx => ({
      mods: zoneMods(zone, active),
      stats,
      enemy: input.enemy,
      attackerLevel: input.main.level,
      mode,
      action,
      policies,
      warn: w,
      warned: warnCodes,
    });

    const damage: Record<CalcMode, number> = { noCrit: 1, crit: 1, expected: 1 };
    const zonesByMode: Record<CalcMode, ZoneResult[]> = { noCrit: [], crit: [], expected: [] };
    const contributionMode: CalcMode = options.contributionMode ?? 'expected';

    for (const mode of MODES) {
      for (const zone of zones) {
        const ctx = makeCtx(zone, mode, warn);
        const value = combineZone(zone.combine, ctx);
        if (!Number.isFinite(value)) {
          issues.push({
            level: 'error',
            code: 'engine.non-finite',
            message: `step ${stepIndex}: zone "${zone.key}" is not a finite number`,
          });
          return emptyResult(issues);
        }
        damage[mode] *= value;
        const contributions =
          mode === contributionMode
            ? ctx.mods.map((m) => {
                const without = makeCtx(zone, mode, noWarn);
                without.mods = ctx.mods.filter((x) => x !== m);
                return { modifierId: m.id, delta: value - combineZone(zone.combine, without) };
              })
            : [];
        const parts = zone.parts?.(ctx);
        const expr = zone.expr ? zone.expr(ctx, value) : defaultZoneExpr(ctx, value, zone);
        zonesByMode[mode].push({
          key: zone.key,
          label: zone.label,
          value,
          order: zone.order,
          contributions,
          expr,
          sourceRefs: zone.sourceRefs,
          format: zone.format,
          ...(parts === undefined ? {} : { parts }),
        });
      }
      if (!Number.isFinite(damage[mode])) {
        flagNonFinite(`step ${stepIndex}: ${mode} product is not a finite number`);
      }
    }

    const single: DamageTriple = { ...damage };
    const count = step.count;
    const noCrit = single.noCrit * count;
    const crit = single.crit * count;
    const expected = single.expected * count;
    if (![noCrit, crit, expected].every(Number.isFinite)) {
      flagNonFinite(`step ${stepIndex}: count product is not a finite number`);
    }
    steps.push({
      stepIndex,
      count,
      single,
      noCrit,
      crit,
      expected,
      zones: zonesByMode[contributionMode],
      zonesByMode,
      warnings: [...warnings],
      inactive,
      mechanism: action.mechanism,
    });
    totalNoCrit += noCrit;
    totalCrit += crit;
    totalExpected += expected;
    if (![totalNoCrit, totalCrit, totalExpected].every(Number.isFinite)) {
      flagNonFinite(`step ${stepIndex}: accumulated total is not a finite number`);
    }
  }

  const allWarnings = new Set<string>(
    issues.filter((i) => i.level === 'warn').map((i) => `${i.code}: ${i.message}`),
  );
  for (const s of steps) for (const w of s.warnings) allWarnings.add(w);

  return {
    ok: !hasError(issues),
    steps,
    totalNoCrit,
    totalCrit,
    totalExpected,
    warnings: [...allWarnings],
    issues,
  };
}
