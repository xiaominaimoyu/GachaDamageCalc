// Timeline reference validation, dynamic effect step classification, and
// hit projection onto the existing game-agnostic `evaluate` kernel.

import { getCatalogued } from '../catalog';
import { checkActionExclusive } from '../schema/actionExclusive';
import {
  TIMELINE_MAX_PROJECTED_CUSTOM_MODIFIERS,
  TIMELINE_MAX_STACK,
  type TimelineBuffWindow,
  type TimelineDamageAction,
  type TimelineEventMatch,
  type TimelineHit,
  type TimelineSpec,
} from '../schema/timeline';
import type { CalcInput, GameData, Id, Modifier, PartyMember, RotationStep } from '../schema/types';
import { evaluate } from './evaluate';
import { matchTags } from './tags';
import type {
  EvaluateOptions,
  GamePlugin,
  Issue,
  StepResult,
} from './types';

export interface ActiveBuffSnapshot {
  buffId: Id;
  modifierId?: Id;
  stacks: number;
  nextExpiryMs: number;
}

export interface HitBlockedBuff {
  buffId: Id;
  reason: 'toggle' | 'tags' | 'condition' | 'other-step';
  detail?: string;
}

export interface ProjectedHitEvaluation {
  ok: boolean;
  step?: StepResult;
  appliedBuffIds: Id[];
  blockedBuffs: HitBlockedBuff[];
  projectedModifiers: readonly Modifier[];
  issues: Issue[];
}

/** Shallow copy of CalcInput with `timeline` removed. Never mutates input. */
export function withoutTimeline(input: CalcInput): CalcInput {
  const copy: CalcInput = {
    gameId: input.gameId,
    dataVersion: input.dataVersion,
    main: input.main,
    teammates: input.teammates,
    enemy: input.enemy,
    rotation: input.rotation,
    customModifiers: input.customModifiers,
  };
  if (input.policies !== undefined) {
    copy.policies = input.policies;
  }
  return copy;
}

/** Check every step in `input.rotation.steps` against action exclusivity rules. */
export function checkRotationActionExclusivity(input: CalcInput): Issue[] {
  const issues: Issue[] = [];
  for (let i = 0; i < input.rotation.steps.length; i++) {
    const step = input.rotation.steps[i]!;
    for (const conflict of checkActionExclusive(step.action)) {
      issues.push({
        level: 'error',
        code: 'action.conflict',
        message: `第 ${i + 1} 步动作无效：rotation.steps.${i}.action.${conflict.path}: ${conflict.message}`,
      });
    }
  }
  return issues;
}

/**
 * Identify effect steps that are completely driven by valid dynamic track buffs,
 * so static `base.stacks-missing` validation can be deferred to per-hit sampling (§2.8.1).
 */
export function classifyDynamicEffectSteps(
  input: CalcInput,
  timeline: TimelineSpec,
): { deferredSteps: Set<number>; issues: Issue[] } {
  const deferredSteps = new Set<number>();
  const issues: Issue[] = [];
  const trackBuffIds = new Set<Id>(
    timeline.buffs.filter((b) => b.target.kind === 'track').map((b) => b.id),
  );

  for (let stepIdx = 0; stepIdx < input.rotation.steps.length; stepIdx++) {
    const step = input.rotation.steps[stepIdx]!;
    if (step.action.effectId === undefined) continue;

    const refs = timeline.actions.filter(
      (a): a is TimelineDamageAction =>
        a.type === 'damage' && a.deletedStep === undefined && a.stepIndex === stepIdx,
    );
    if (refs.length === 0) continue;

    const allBoundToValidTrack = refs.every(
      (a) =>
        a.deletedEffectTrack === undefined &&
        a.effectStackTrackId !== undefined &&
        trackBuffIds.has(a.effectStackTrackId),
    );
    if (!allBoundToValidTrack) continue;

    // Static stacks, if present on a fully dynamic step, must still be a valid 1-99 integer.
    if (step.action.stacks !== undefined) {
      const s = step.action.stacks;
      if (!Number.isInteger(s) || s < 1 || s > TIMELINE_MAX_STACK) {
        issues.push({
          level: 'error',
          code: 'timeline.stack-invalid',
          message: `rotation.steps[${stepIdx}].action.stacks: 静态层数必须为 1–${TIMELINE_MAX_STACK} 的整数`,
        });
        continue;
      }
    }
    deferredSteps.add(stepIdx);
  }

  return { deferredSteps, issues };
}

interface PartyLookup {
  members: PartyMember[];
  counts: Map<Id, number>;
  byId: Map<Id, PartyMember>;
  teammateIds: Set<Id>;
}

function buildPartyLookup(input: CalcInput): PartyLookup {
  const members = [input.main, ...input.teammates];
  const counts = new Map<Id, number>();
  const byId = new Map<Id, PartyMember>();
  for (const m of members) {
    counts.set(m.characterId, (counts.get(m.characterId) ?? 0) + 1);
    if (!byId.has(m.characterId)) byId.set(m.characterId, m);
  }
  const teammateIds = new Set(input.teammates.map((t) => t.characterId));
  return { members, counts, byId, teammateIds };
}

function checkModifierStacking(
  mod: Modifier,
  buff: TimelineBuffWindow,
  path: string,
  pushErr: (code: string, path: string, msg: string) => void,
): void {
  if (mod.op === 'set' || mod.op === 'convert') {
    if (buff.stacking !== undefined) {
      pushErr('timeline.stack-config', `${path}.stacking`, `${mod.op} 修饰器不支持时间轴叠层`);
    }
    return;
  }
  if (mod.stacks !== undefined) {
    if (mod.stacks.max === 0) {
      pushErr('timeline.stack-config', `${path}.target`, '目标修饰器 stacks.max 为 0，不能绑定为时间轴叠层 Buff');
      return;
    }
    if (buff.stacking === undefined) {
      pushErr('timeline.stack-config', `${path}.stacking`, '目标修饰器带 stacks，Buff 必须配置 stacking');
      return;
    }
    if (buff.stacking.maxStacks !== mod.stacks.max) {
      pushErr(
        'timeline.stack-config',
        `${path}.stacking.maxStacks`,
        `stacking.maxStacks (${buff.stacking.maxStacks}) 必须等于目标修饰器 stacks.max (${mod.stacks.max})`,
      );
    }
  } else if (buff.stacking !== undefined) {
    pushErr('timeline.stack-config', `${path}.stacking`, '目标修饰器不带 stacks，Buff 禁止配置 stacking');
  }
}

/**
 * Validate all reference constraints (§4.3 & §4.5) for an enabled timeline.
 * Returns deterministically sorted error issues.
 */
export function validateTimelineReferences(
  input: CalcInput,
  data: GameData,
  timeline: TimelineSpec,
  globalPluginMods: readonly Modifier[],
): { issues: Issue[]; warnings: Issue[] } {
  const errItems: { path: string; code: string; message: string }[] = [];
  const warnings: Issue[] = [];

  const pushErr = (code: string, path: string, msg: string) => {
    errItems.push({ path, code, message: `${path}: ${msg}` });
  };

  const party = buildPartyLookup(input);
  const checkPartyChar = (charId: Id, path: string): PartyMember | undefined => {
    const count = party.counts.get(charId) ?? 0;
    if (count === 0) {
      pushErr('timeline.ref-invalid', path, `角色不在当前队伍中：${charId}`);
      return undefined;
    }
    if (count > 1) {
      pushErr('timeline.ref-ambiguous', path, `队伍中存在重复角色，引用存在歧义：${charId}`);
      return undefined;
    }
    return party.byId.get(charId);
  };

  if (timeline.initialActiveId !== undefined) {
    checkPartyChar(timeline.initialActiveId, 'timeline.initialActiveId');
  }

  const actionsById = new Map(timeline.actions.map((a) => [a.id, a]));
  const buffsById = new Map(timeline.buffs.map((b) => [b.id, b]));
  const mainChar = getCatalogued(data.characters, input.main.characterId);

  for (let i = 0; i < timeline.actions.length; i++) {
    const a = timeline.actions[i]!;
    const p = `timeline.actions[${i}]`;
    const member = checkPartyChar(a.characterId, `${p}.characterId`);

    if (a.type === 'damage') {
      if (member !== undefined && a.characterId !== input.main.characterId) {
        pushErr('timeline.unsupported-actor', `${p}.characterId`, '首版伤害动作仅支持主角色');
      }
      if (a.deletedStep !== undefined) {
        pushErr('timeline.ref-invalid', `${p}.deletedStep`, `引用的原轮换步骤已删除（原标识：${a.deletedStep.formerId}）`);
      } else if (a.stepIndex !== undefined) {
        const step = input.rotation.steps[a.stepIndex];
        if (!step) {
          pushErr('timeline.ref-invalid', `${p}.stepIndex`, `轮换步骤下标越界：${a.stepIndex}`);
        } else {
          if (step.action.id !== a.stepActionId) {
            pushErr(
              'timeline.ref-invalid',
              `${p}.stepActionId`,
              `步骤动作 id 不匹配（期望 ${step.action.id}，实际 ${a.stepActionId ?? ''}）`,
            );
          }
          if (a.occurrence >= step.count) {
            pushErr(
              'timeline.ref-invalid',
              `${p}.occurrence`,
              `使用次数下标 ${a.occurrence} 超出原步骤次数 ${step.count}`,
            );
          }

          // Effect track validation
          if (a.deletedEffectTrack !== undefined) {
            pushErr(
              'timeline.ref-invalid',
              `${p}.deletedEffectTrack`,
              `引用的效应层数轨道已删除（原标识：${a.deletedEffectTrack.formerId}）`,
            );
          } else if (a.effectStackTrackId !== undefined) {
            if (step.action.effectId === undefined) {
              pushErr('timeline.ref-invalid', `${p}.effectStackTrackId`, '仅效应步骤可绑定 effectStackTrackId');
            } else {
              const trackBuff = buffsById.get(a.effectStackTrackId);
              if (!trackBuff || trackBuff.target.kind !== 'track') {
                pushErr(
                  'timeline.ref-invalid',
                  `${p}.effectStackTrackId`,
                  `未找到有效的 track Buff：${a.effectStackTrackId}`,
                );
              }
            }
          }

          // Split hits vs single hit validation
          const isSingleDefault = a.hits.length === 1 && a.hits[0]!.hitLabel === undefined;
          if (!isSingleDefault) {
            if (step.action.effectId !== undefined) {
              pushErr('timeline.hit-invalid', `${p}.hits`, '效应步骤只允许单次采样且不填 hitLabel');
            } else if (step.action.hitLabel !== undefined) {
              pushErr('timeline.hit-invalid', `${p}.hits`, '原步骤已指定 hitLabel 时只允许单次采样');
            } else {
              const skill = mainChar?.skills.find((s) => s.id === step.action.skillId);
              if (skill) {
                const expectedLabels = skill.hits.map((h) => h.label);
                const expectedSet = new Set(expectedLabels);
                const seenLabels = new Set<string>();
                let splitOk = true;
                for (let hIdx = 0; hIdx < a.hits.length; hIdx++) {
                  const lbl = a.hits[hIdx]!.hitLabel;
                  if (lbl === undefined) {
                    pushErr('timeline.hit-invalid', `${p}.hits[${hIdx}].hitLabel`, '拆分采样时每段命中必须填写 hitLabel');
                    splitOk = false;
                  } else if (!expectedSet.has(lbl)) {
                    pushErr('timeline.hit-invalid', `${p}.hits[${hIdx}].hitLabel`, `未知的技能命中标签：${lbl}`);
                    splitOk = false;
                  } else if (seenLabels.has(lbl)) {
                    pushErr('timeline.hit-invalid', `${p}.hits[${hIdx}].hitLabel`, `拆分命中标签重复：${lbl}`);
                    splitOk = false;
                  } else {
                    seenLabels.add(lbl);
                  }
                }
                if (splitOk && seenLabels.size !== expectedSet.size) {
                  const missing = expectedLabels.filter((l) => !seenLabels.has(l));
                  pushErr(
                    'timeline.hit-invalid',
                    `${p}.hits`,
                    `拆分采样必须覆盖该技能的全部命中段，缺少：${missing.join('、')}`,
                  );
                }
              }
            }
          }
        }
      }
    }
  }

  // Global modifier lookup + all existing modifier ids (for manual id collision check)
  const allGlobalMods: Modifier[] = [
    ...globalPluginMods,
    ...input.customModifiers,
    ...(input.enemy.extra ?? []),
  ];
  const allExistingModIds = new Set<Id>(allGlobalMods.map((m) => m.id));
  for (const step of input.rotation.steps) {
    for (const m of step.tempModifiers ?? []) allExistingModIds.add(m.id);
  }

  const controlledTargets = new Set<string>();
  const manualModIds = new Set<Id>();

  const checkEventMatch = (m: TimelineEventMatch, path: string): void => {
    if (m.deletedAction !== undefined) {
      pushErr('timeline.ref-invalid', `${path}.deletedAction`, `引用的时间轴动作已删除（原标识：${m.deletedAction.formerId}）`);
    }
    if (m.deletedHit !== undefined) {
      pushErr('timeline.ref-invalid', `${path}.deletedHit`, `引用的时间轴命中已删除（原标识：${m.deletedHit.formerId}）`);
    }
    if (m.actionId !== undefined) {
      const targetAction = actionsById.get(m.actionId);
      if (!targetAction) {
        pushErr('timeline.ref-invalid', `${path}.actionId`, `未找到时间轴动作：${m.actionId}`);
      } else if (m.hitId !== undefined) {
        if (targetAction.type !== 'damage' || !targetAction.hits.some((h) => h.id === m.hitId)) {
          pushErr('timeline.ref-invalid', `${path}.hitId`, `动作 ${m.actionId} 中未找到命中：${m.hitId}`);
        }
      }
    }
    if (m.characterId !== undefined) {
      checkPartyChar(m.characterId, `${path}.characterId`);
    }
  };

  for (let i = 0; i < timeline.buffs.length; i++) {
    const b = timeline.buffs[i]!;
    const p = `timeline.buffs[${i}]`;

    // Source reference checks
    const src = b.source;
    if (src.kind === 'character') {
      checkPartyChar(src.characterId, `${p}.source.characterId`);
    } else if (src.kind === 'teammate') {
      const m = checkPartyChar(src.characterId, `${p}.source.characterId`);
      if (m !== undefined && !party.teammateIds.has(src.characterId)) {
        pushErr('timeline.ref-invalid', `${p}.source.characterId`, `teammate 来源必须指向队友：${src.characterId}`);
      }
    } else if (src.kind === 'weapon') {
      const m = checkPartyChar(src.characterId, `${p}.source.characterId`);
      if (m !== undefined && m.weaponId !== src.weaponId) {
        pushErr('timeline.ref-invalid', `${p}.source.weaponId`, `角色 ${src.characterId} 未装备武器 ${src.weaponId}`);
      }
    } else if (src.kind === 'echo') {
      const m = checkPartyChar(src.characterId, `${p}.source.characterId`);
      if (m !== undefined && src.echoIndex >= m.echoes.length) {
        pushErr('timeline.ref-invalid', `${p}.source.echoIndex`, `角色 ${src.characterId} 不存在声骸下标 ${src.echoIndex}`);
      }
    } else if (src.kind === 'set') {
      const m = checkPartyChar(src.characterId, `${p}.source.characterId`);
      if (m !== undefined && !m.echoes.some((e) => e.setId === src.setId)) {
        pushErr('timeline.ref-invalid', `${p}.source.setId`, `角色 ${src.characterId} 未装备套装 ${src.setId}`);
      }
    }

    // Target reference checks
    if (b.target.kind === 'existing') {
      if (b.target.deletedStep !== undefined) {
        pushErr(
          'timeline.ref-invalid',
          `${p}.target.deletedStep`,
          `引用的原轮换步骤已删除（原标识：${b.target.deletedStep.formerId}）`,
        );
      } else if (b.target.stepIndex !== undefined) {
        const step = input.rotation.steps[b.target.stepIndex];
        if (!step) {
          pushErr('timeline.ref-invalid', `${p}.target.stepIndex`, `轮换步骤下标越界：${b.target.stepIndex}`);
        } else {
          const targetModId = b.target.modifierId;
          const matches = (step.tempModifiers ?? []).filter((m) => m.id === targetModId);
          if (matches.length === 0) {
            pushErr(
              'timeline.ref-invalid',
              `${p}.target.modifierId`,
              `第 ${b.target.stepIndex + 1} 步临时修饰器中未找到：${b.target.modifierId}`,
            );
          } else if (matches.length > 1) {
            pushErr(
              'timeline.ref-ambiguous',
              `${p}.target.modifierId`,
              `第 ${b.target.stepIndex + 1} 步临时修饰器匹配到多个相同 id：${b.target.modifierId}`,
            );
          } else {
            const ctrlKey = `step:${b.target.stepIndex}:${b.target.modifierId}`;
            if (controlledTargets.has(ctrlKey)) {
              pushErr('timeline.duplicate-id', `${p}.target.modifierId`, `修饰器 ${b.target.modifierId} 已被其他 Buff 控制`);
            } else {
              controlledTargets.add(ctrlKey);
            }
            checkModifierStacking(matches[0]!, b, p, pushErr);
          }
        }
      } else {
        const targetModId = b.target.modifierId;
        const matches = allGlobalMods.filter((m) => m.id === targetModId);
        if (matches.length === 0) {
          pushErr('timeline.ref-invalid', `${p}.target.modifierId`, `未找到修饰器：${b.target.modifierId}`);
        } else if (matches.length > 1) {
          pushErr('timeline.ref-ambiguous', `${p}.target.modifierId`, `修饰器匹配到多个相同 id：${b.target.modifierId}`);
        } else {
          const ctrlKey = `global:${b.target.modifierId}`;
          if (controlledTargets.has(ctrlKey)) {
            pushErr('timeline.duplicate-id', `${p}.target.modifierId`, `修饰器 ${b.target.modifierId} 已被其他 Buff 控制`);
          } else {
            controlledTargets.add(ctrlKey);
          }
          checkModifierStacking(matches[0]!, b, p, pushErr);
          if (input.policies && Object.prototype.hasOwnProperty.call(input.policies, `stacks:${b.target.modifierId}`)) {
            warnings.push({
              level: 'warn',
              code: 'timeline.stack-override',
              message: `Buff ${b.id} 的时间轴层数将覆盖静态策略 stacks:${b.target.modifierId}`,
            });
          }
        }
      }
    } else if (b.target.kind === 'manual') {
      const mod = b.target.modifier;
      if (allExistingModIds.has(mod.id) || manualModIds.has(mod.id)) {
        pushErr('timeline.duplicate-id', `${p}.target.modifier.id`, `手动修饰器 id 与现有修饰器冲突：${mod.id}`);
      } else {
        manualModIds.add(mod.id);
      }
      checkModifierStacking(mod, b, p, pushErr);
    } else if (b.target.kind === 'track') {
      if (b.stacking === undefined) {
        pushErr('timeline.stack-config', `${p}.stacking`, 'track 类型 Buff 必须配置 stacking');
      }
    }

    // Event matches
    if (b.trigger.kind === 'event') {
      checkEventMatch(b.trigger.on, `${p}.trigger.on`);
    }
    if (b.endOn !== undefined) {
      for (let eIdx = 0; eIdx < b.endOn.length; eIdx++) {
        const cond = b.endOn[eIdx]!;
        if (cond.kind === 'event') {
          checkEventMatch(cond.on, `${p}.endOn[${eIdx}].on`);
        }
      }
    }
    if (b.consume !== undefined) {
      checkEventMatch(b.consume.on, `${p}.consume.on`);
    }
    if (b.switchRule?.mode === 'removeOnLeave' && b.switchRule.characterId !== undefined) {
      checkPartyChar(b.switchRule.characterId, `${p}.switchRule.characterId`);
    }
  }

  errItems.sort(
    (a, b) => a.path.localeCompare(b.path) || a.code.localeCompare(b.code) || a.message.localeCompare(b.message),
  );
  return {
    issues: errItems.map((e) => ({ level: 'error' as const, code: e.code, message: e.message })),
    warnings,
  };
}

function projectModifier(
  mod: Modifier,
  activeStacks: number,
  toggleMode: 'require' | 'override',
): Modifier {
  const clone: Modifier = { ...mod };
  if (toggleMode === 'override') {
    delete clone.toggle;
  }
  if (mod.stacks !== undefined) {
    clone.stacks = { ...mod.stacks, default: activeStacks };
  }
  return clone;
}

function resolveHitTags(
  data: GameData,
  input: CalcInput,
  step: RotationStep,
  options: EvaluateOptions,
): ReadonlySet<string> {
  const tags = new Set<string>();
  if (step.action.effectId !== undefined) {
    const effect =
      data.effects && Object.hasOwn(data.effects, step.action.effectId)
        ? data.effects[step.action.effectId]
        : undefined;
    if (effect && effect.mechanism === 'effect') {
      tags.add(`element:${effect.element}`);
      tags.add(`effect:${effect.id}`);
      if (step.action.hitLabel !== undefined) tags.add(`hit:${step.action.hitLabel}`);
      for (const t of step.action.extraTags ?? []) tags.add(t);
    }
    return tags;
  }
  const character = getCatalogued(data.characters, input.main.characterId);
  const skill = character?.skills.find((s) => s.id === step.action.skillId);
  if (!character || !skill) return tags;
  for (const t of skill.tags) tags.add(t);
  tags.add(skill.dmgType);
  tags.add(`element:${character.element}`);
  tags.add(`skill:${skill.id}`);
  if (step.action.hitLabel !== undefined) tags.add(`hit:${step.action.hitLabel}`);
  for (const t of step.action.extraTags ?? []) tags.add(t);
  if (options.matchNameType === true) tags.add(skill.nameType);
  return tags;
}

/**
 * Project a single timeline hit onto the existing `evaluate` kernel without duplicating
 * any damage formulas or modifying `evaluate.ts`.
 */
export function evaluateProjectedHit(params: {
  plugin: GamePlugin;
  data: GameData;
  original: CalcInput;
  timeline: TimelineSpec;
  action: TimelineDamageAction;
  hit: TimelineHit;
  activeBuffs: readonly ActiveBuffSnapshot[];
  cachedGlobalPluginMods: readonly Modifier[];
  deferredEffectSteps: ReadonlySet<number>;
  options: EvaluateOptions;
}): ProjectedHitEvaluation {
  const {
    plugin,
    data,
    original,
    timeline,
    action,
    hit,
    activeBuffs,
    cachedGlobalPluginMods,
    deferredEffectSteps,
    options,
  } = params;

  const stepIndex = action.stepIndex!;
  const origStep = original.rotation.steps[stepIndex]!;
  const activeMap = new Map(activeBuffs.map((a) => [a.buffId, a]));

  // 1. Resolve dynamic effect stack if bound to a track buff (§2.8.1).
  let dynamicStacks: number | undefined;
  if (action.effectStackTrackId !== undefined) {
    const trackBuff = timeline.buffs.find((b) => b.id === action.effectStackTrackId);
    const activeTrack = activeMap.get(action.effectStackTrackId);
    const stacks = activeTrack?.stacks ?? 0;
    if (stacks === 0) {
      return {
        ok: false,
        appliedBuffIds: [],
        blockedBuffs: [],
        projectedModifiers: [],
        issues: [
          {
            level: 'error',
            code: 'base.stacks-missing',
            message: `动作 ${action.id} 命中 ${hit.id}（第 ${stepIndex + 1} 步）：采样时刻效应层数为 0（未录入，不插值、不补值）`,
          },
        ],
      };
    }
    const maxAllowed = trackBuff?.stacking?.maxStacks ?? TIMELINE_MAX_STACK;
    if (!Number.isInteger(stacks) || stacks < 0 || stacks > TIMELINE_MAX_STACK || stacks > maxAllowed) {
      return {
        ok: false,
        appliedBuffIds: [],
        blockedBuffs: [],
        projectedModifiers: [],
        issues: [
          {
            level: 'error',
            code: 'timeline.stack-invalid',
            message: `动作 ${action.id} 命中 ${hit.id}（第 ${stepIndex + 1} 步）：动态效应层数 ${stacks} 非法`,
          },
        ],
      };
    }
    dynamicStacks = stacks;
  }

  // 2. Build controlled modifier lookups for global and current step.
  const globalControlled = new Map<Id, TimelineBuffWindow>();
  const stepControlled = new Map<Id, TimelineBuffWindow>();
  for (const b of timeline.buffs) {
    if (b.target.kind === 'existing') {
      if (b.target.stepIndex === undefined) {
        globalControlled.set(b.target.modifierId, b);
      } else if (b.target.stepIndex === stepIndex) {
        stepControlled.set(b.target.modifierId, b);
      }
    }
  }

  const transformList = (
    mods: readonly Modifier[],
    controlMap: ReadonlyMap<Id, TimelineBuffWindow>,
  ): Modifier[] => {
    const out: Modifier[] = [];
    for (const m of mods) {
      const ctrl = controlMap.get(m.id);
      if (!ctrl) {
        out.push(m); // Uncontrolled modifier: keep exact original reference & order
        continue;
      }
      const active = activeMap.get(ctrl.id);
      if (!active) continue; // Inactive controlled modifier: removed
      const toggleMode = ctrl.target.kind === 'existing' ? (ctrl.target.toggleMode ?? 'require') : 'require';
      out.push(projectModifier(m, active.stacks, toggleMode));
    }
    return out;
  };

  // Active manual modifiers appended in declaration order.
  const activeManualMods: Modifier[] = [];
  const buffToProjectedMod = new Map<Id, Modifier>();

  const transformedGlobalPlugin = transformList(cachedGlobalPluginMods, globalControlled);
  const transformedCustom = transformList(original.customModifiers, globalControlled);
  const transformedEnemyExtra =
    original.enemy.extra === undefined
      ? undefined
      : transformList(original.enemy.extra, globalControlled);
  const transformedTemp =
    origStep.tempModifiers === undefined
      ? undefined
      : transformList(origStep.tempModifiers, stepControlled);

  for (const b of timeline.buffs) {
    const active = activeMap.get(b.id);
    if (!active) continue;
    if (b.target.kind === 'manual') {
      const projectedMod = projectModifier(b.target.modifier, active.stacks, b.target.toggleMode ?? 'require');
      activeManualMods.push(projectedMod);
      buffToProjectedMod.set(b.id, projectedMod);
    } else if (b.target.kind === 'existing') {
      const list =
        b.target.stepIndex === undefined
          ? [...transformedGlobalPlugin, ...transformedCustom, ...(transformedEnemyExtra ?? [])]
          : b.target.stepIndex === stepIndex
            ? (transformedTemp ?? [])
            : [];
      const targetModId = b.target.modifierId;
      const found = list.find((m) => m.id === targetModId);
      if (found) buffToProjectedMod.set(b.id, found);
    }
  }

  const projectedCustomModifiers = [...transformedCustom, ...activeManualMods];
  if (projectedCustomModifiers.length > TIMELINE_MAX_PROJECTED_CUSTOM_MODIFIERS) {
    return {
      ok: false,
      appliedBuffIds: [],
      blockedBuffs: [],
      projectedModifiers: [],
      issues: [
        {
          level: 'error',
          code: 'timeline.limit',
          message: `动作 ${action.id} 命中 ${hit.id}：投影后的自定义修饰器数量超过上限 ${TIMELINE_MAX_PROJECTED_CUSTOM_MODIFIERS}`,
        },
      ],
    };
  }

  // 3. Build projected step and re-check action exclusivity.
  const projectedAction = {
    ...origStep.action,
    ...(hit.hitLabel !== undefined ? { hitLabel: hit.hitLabel } : {}),
    ...(dynamicStacks !== undefined ? { stacks: dynamicStacks } : {}),
  };
  const conflicts = checkActionExclusive(projectedAction);
  if (conflicts.length > 0) {
    return {
      ok: false,
      appliedBuffIds: [],
      blockedBuffs: [],
      projectedModifiers: [],
      issues: conflicts.map((c) => ({
        level: 'error' as const,
        code: 'action.conflict',
        message: `动作 ${action.id} 命中 ${hit.id}（第 ${stepIndex + 1} 步）：${c.path}: ${c.message}`,
      })),
    };
  }

  const projectedStep: RotationStep = {
    ...origStep,
    action: projectedAction,
    count: 1,
    ...(transformedTemp !== undefined ? { tempModifiers: transformedTemp } : {}),
  };

  // Strip stacks:<id> policies for buffs controlled by timeline so evaluate doesn't re-override them.
  const projectedInput: CalcInput = {
    ...original,
    rotation: { ...original.rotation, steps: [projectedStep] },
    customModifiers: projectedCustomModifiers,
    enemy:
      transformedEnemyExtra === undefined
        ? original.enemy
        : { ...original.enemy, extra: transformedEnemyExtra },
  };

  const fullRotationWithProjectedStep: CalcInput = {
    ...original,
    rotation: {
      ...original.rotation,
      steps: original.rotation.steps.map((s, idx) => (idx === stepIndex ? projectedStep : s)),
    },
    customModifiers: projectedCustomModifiers,
    enemy: projectedInput.enemy,
  };

  const otherDeferred = new Set<number>(deferredEffectSteps);
  otherDeferred.delete(stepIndex);

  // 4. Proxy-wrap plugin to preserve all properties/optional methods and full-rotation context (§3.2).
  const wrappedPlugin: GamePlugin = new Proxy(plugin, {
    get(target, prop, receiver) {
      if (prop === 'collectModifiers') {
        return () => transformedGlobalPlugin;
      }
      if (prop === 'validate') {
        return (_inp: CalcInput, d: GameData): Issue[] => {
          const raw =
            typeof target.validateTimelineBase === 'function'
              ? target.validateTimelineBase(fullRotationWithProjectedStep, d, otherDeferred)
              : target.validate(fullRotationWithProjectedStep, d);
          // Whole-rotation warnings were already collected once at entry; only forward errors here.
          return raw.filter((issue) => issue.level === 'error');
        };
      }
      const val = Reflect.get(target, prop, receiver);
      if (typeof val !== 'function') return val;
      if (
        prop === 'zonesFor' ||
        prop === 'resolveBaseStat' ||
        prop === 'resolveMotionValue' ||
        prop === 'resolveStatParts' ||
        prop === 'panelSnapshot'
      ) {
        return (...args: unknown[]) => {
          const rewritten = args.map((arg) => (arg === projectedInput ? fullRotationWithProjectedStep : arg));
          return (val as (...a: unknown[]) => unknown).apply(target, rewritten);
        };
      }
      return (val as (...a: unknown[]) => unknown).bind(target);
    },
  });

  const calc = evaluate(wrappedPlugin, data, projectedInput, options);
  const allProjectedMods: Modifier[] = [
    ...transformedGlobalPlugin,
    ...projectedCustomModifiers,
    ...(transformedEnemyExtra ?? []),
    ...(transformedTemp ?? []),
  ];

  if (!calc.ok || calc.steps.length === 0) {
    const labeledIssues = calc.issues.map((iss) => ({
      level: iss.level,
      code: iss.code,
      message: `动作 ${action.id} 命中 ${hit.id}（第 ${stepIndex + 1} 步）：${iss.message}`,
    }));
    return {
      ok: false,
      appliedBuffIds: [],
      blockedBuffs: [],
      projectedModifiers: allProjectedMods,
      issues: labeledIssues,
    };
  }

  const rawStep = calc.steps[0]!;
  const restoredStep: StepResult = { ...rawStep, stepIndex };

  // 5. Determine appliedBuffIds and blockedBuffs for active non-track buffs.
  const hitTags = resolveHitTags(data, original, projectedStep, options);
  const inactiveReasons = new Map(restoredStep.inactive.map((x) => [x.modifierId, x.reason]));
  const appliedBuffIds: Id[] = [];
  const blockedBuffs: HitBlockedBuff[] = [];

  for (const ab of activeBuffs) {
    const buff = timeline.buffs.find((b) => b.id === ab.buffId);
    if (!buff || buff.target.kind === 'track') continue;
    if (buff.target.kind === 'existing' && buff.target.stepIndex !== undefined && buff.target.stepIndex !== stepIndex) {
      blockedBuffs.push({
        buffId: buff.id,
        reason: 'other-step',
        detail: `绑定到第 ${buff.target.stepIndex + 1} 步的临时修饰器`,
      });
      continue;
    }
    const mod = buffToProjectedMod.get(buff.id);
    if (!mod) continue;
    if (mod.toggle !== undefined && !projectedStep.toggles.includes(mod.toggle)) {
      blockedBuffs.push({
        buffId: buff.id,
        reason: 'toggle',
        detail: `步骤未开启开关 ${mod.toggle}`,
      });
      continue;
    }
    if (!matchTags(mod.appliesTo, hitTags)) {
      blockedBuffs.push({
        buffId: buff.id,
        reason: 'tags',
        detail: '修饰器标签与本次命中不匹配',
      });
      continue;
    }
    const condDetail = inactiveReasons.get(mod.id);
    if (condDetail !== undefined) {
      blockedBuffs.push({
        buffId: buff.id,
        reason: 'condition',
        detail: condDetail,
      });
      continue;
    }
    appliedBuffIds.push(buff.id);
  }

  return {
    ok: true,
    step: restoredStep,
    appliedBuffIds,
    blockedBuffs,
    projectedModifiers: allProjectedMods,
    issues: calc.issues
      .filter((i) => i.level === 'warn')
      .map((iss) => ({
        level: 'warn' as const,
        code: iss.code,
        message: `动作 ${action.id} 命中 ${hit.id}（第 ${stepIndex + 1} 步）：${iss.message}`,
      })),
  };
}
