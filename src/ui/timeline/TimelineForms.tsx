// Action and Buff authoring forms for the timeline editor.
// Covers all TimelineSpec fields, explicit [start, end) window validation,
// four invalid-reference repair flows, uncertain checkboxes (without F-codes),
// and keyboard-accessible fieldsets/legends.

import { useRef } from 'react';
import { getCatalogued } from '../../catalog';
import type { GamePlugin } from '../../engine/types';
import type {
  Ms,
  TimelineAction,
  TimelineActionKind,
  TimelineBuffWindow,
  TimelineDamageAction,
  TimelineEventMatch,
  TimelineSpec,
} from '../../schema/timeline';
import type { CalcInput, GameData, Id, Modifier } from '../../schema/types';
import { InvalidRefRepair } from './InvalidRefRepair';
import { TimeField } from './TimeField';
import {
  ACTION_TYPE_LABEL,
  SOURCE_KIND_LABEL,
  actionLabel,
  characterName,
  formatTimeValue,
  parseTimeInput,
  stepLabel,
  type TimelineUnit,
} from './model';

const DAMAGE_KINDS: TimelineActionKind[] = [
  'basic',
  'heavy',
  'skill',
  'liberation',
  'intro',
  'outro',
  'echo',
  'effect',
];
const ALL_KINDS: TimelineActionKind[] = [...DAMAGE_KINDS, 'custom'];

function genId(prefix: string, existing: Set<string>): string {
  let n = existing.size + 1;
  while (existing.has(`${prefix}-${n}`)) n += 1;
  return `${prefix}-${n}`;
}

/* ---------- Action Editor ---------- */

export function TimelineActionsForm({
  timeline,
  input,
  data,
  plugin,
  unit,
  expandedActionId,
  onExpandAction,
  onUpdateTimeline,
  onRequestDeleteAction,
  onRequestDeleteHit,
  onInvalidChange,
  onAnnounce,
}: {
  timeline: TimelineSpec;
  input: CalcInput;
  data: GameData;
  plugin: GamePlugin;
  unit: TimelineUnit;
  expandedActionId: string | null;
  onExpandAction: (id: string | null) => void;
  onUpdateTimeline: (tag: string, fn: (tl: TimelineSpec) => TimelineSpec) => void;
  onRequestDeleteAction: (actionId: Id, triggerEl: HTMLElement | null) => void;
  onRequestDeleteHit: (actionId: Id, hitId: Id, triggerEl: HTMLElement | null) => void;
  onInvalidChange: (fieldId: string, error: string | undefined) => void;
  onAnnounce: (msg: string) => void;
}) {
  const addBtnRef = useRef<HTMLButtonElement>(null);
  const partyIds = [input.main.characterId, ...input.teammates.map((t) => t.characterId)];
  const trackBuffs = timeline.buffs.filter((b) => b.target.kind === 'track');
  const stepOptions = input.rotation.steps.map((_, idx) => ({
    value: String(idx),
    label: stepLabel(data, input, idx),
  }));

  const addAction = (type: TimelineAction['type']) => {
    const id = genId('act', new Set(timeline.actions.map((a) => a.id)));
    let next: TimelineAction;
    if (type === 'switch') {
      next = {
        id,
        type: 'switch',
        characterId: input.teammates[0]?.characterId ?? input.main.characterId,
        startMs: 0,
        endMs: 0,
      };
    } else if (type === 'trigger') {
      next = {
        id,
        type: 'trigger',
        kind: 'custom',
        characterId: input.main.characterId,
        startMs: 0,
        endMs: 0,
      };
    } else {
      const firstStep = input.rotation.steps[0];
      const isEff = Boolean(firstStep?.action.effectId);
      next = {
        id,
        type: 'damage',
        kind: isEff ? 'effect' : 'skill',
        characterId: input.main.characterId,
        stepIndex: firstStep ? 0 : undefined,
        stepActionId: firstStep?.action.id,
        occurrence: 0,
        startMs: 0,
        endMs: 0,
        hits: [{ id: 'h1', hitAtMs: 0 }],
      };
    }
    onUpdateTimeline('timeline.action.add', (tl) => ({ ...tl, actions: [...tl.actions, next] }));
    onExpandAction(id);
    onAnnounce(`已新增${ACTION_TYPE_LABEL[type]} ${id}。`);
  };

  const patchAction = (actionId: Id, tag: string, fn: (a: TimelineAction) => TimelineAction) => {
    onUpdateTimeline(tag, (tl) => ({
      ...tl,
      actions: tl.actions.map((a) => (a.id === actionId ? fn(a) : a)),
    }));
  };

  return (
    <section className="tl-subpanel" aria-labelledby="tl-actions-heading">
      <div className="tl-subpanel-head">
        <h3 id="tl-actions-heading" className="tl-subtitle">
          动作编辑（{timeline.actions.length}）
        </h3>
        <div className="tl-btn-row">
          <button
            ref={addBtnRef}
            type="button"
            className="btn btn-sm"
            disabled={input.rotation.steps.length === 0}
            onClick={() => addAction('damage')}
          >
            + 伤害动作
          </button>
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => addAction('trigger')}>
            + 触发动作
          </button>
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => addAction('switch')}>
            + 切换角色
          </button>
        </div>
      </div>

      {input.rotation.steps.length === 0 && (
        <p className="notice" data-tone="info">
          原轮换还没有步骤。请先在轮换编辑区添加步骤，再为伤害动作选择对应步骤。
        </p>
      )}

      {timeline.actions.length === 0 ? (
        <p className="tl-help">尚未添加时间轴动作。可点击上方按钮添加伤害、触发或切人动作。</p>
      ) : (
        <ul className="tl-item-list">
          {timeline.actions.map((act, idx) => {
            const isOpen = expandedActionId === act.id;
            const title = actionLabel(act, data, input);
            const step =
              act.type === 'damage' && act.stepIndex !== undefined
                ? input.rotation.steps[act.stepIndex]
                : undefined;
            const isEffectStep = Boolean(step?.action.effectId);
            const mainChar = getCatalogued(data.characters, input.main.characterId);
            const skill = step?.action.skillId
              ? mainChar?.skills.find((s) => s.id === step.action.skillId)
              : undefined;
            const canSplit =
              act.type === 'damage' &&
              step !== undefined &&
              !isEffectStep &&
              !step.action.hitLabel &&
              (skill?.hits.length ?? 0) > 1;
            const isSplit = act.type === 'damage' && act.hits.some((h) => h.hitLabel !== undefined);
            const hasInvalid =
              act.type === 'damage' && (Boolean(act.deletedStep) || Boolean(act.deletedEffectTrack));

            return (
              <li
                key={act.id}
                id={`tl-action-${act.id}`}
                className={`tl-item-card${hasInvalid ? ' tl-invalid-card' : ''}`}
              >
                <div className="tl-item-head">
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm tl-item-toggle"
                    aria-expanded={isOpen}
                    onClick={() => onExpandAction(isOpen ? null : act.id)}
                  >
                    <span>{isOpen ? '▾' : '▸'}</span>
                    <strong>{title}</strong>
                    <span className="chip">{ACTION_TYPE_LABEL[act.type]}</span>
                    {hasInvalid && (
                      <span className="chip" data-tone="bad">
                        引用已失效
                      </span>
                    )}
                  </button>
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    aria-label={`删除动作 ${act.id}`}
                    onClick={(e) => {
                      const fallbackFocus = () => {
                        const nextSibling = timeline.actions[idx + 1] ?? timeline.actions[idx - 1];
                        if (nextSibling) {
                          document.getElementById(`tl-action-${nextSibling.id}`)?.querySelector('button')?.focus();
                        } else {
                          addBtnRef.current?.focus();
                        }
                      };
                      onRequestDeleteAction(act.id, e.currentTarget);
                      window.requestAnimationFrame(fallbackFocus);
                    }}
                  >
                    删除
                  </button>
                </div>

                {isOpen && (
                  <div className="tl-item-body">
                    <div className="tl-form-grid">
                      {/* Kind */}
                      {act.type !== 'switch' && (
                        <div className="tl-field">
                          <label htmlFor={`tl-action-${act.id}-kind`} className="tl-label">
                            动作类型
                          </label>
                          <select
                            id={`tl-action-${act.id}-kind`}
                            className="tl-select"
                            value={act.kind}
                            onChange={(e) => {
                              const nextKind = e.target.value as TimelineActionKind;
                              patchAction(act.id, 'timeline.action.kind', (a) => {
                                if (a.type === 'switch') return a;
                                if (a.type === 'damage') {
                                  return nextKind === 'custom' ? a : { ...a, kind: nextKind };
                                }
                                return { ...a, kind: nextKind };
                              });
                            }}
                          >
                            {(act.type === 'damage' ? DAMAGE_KINDS : ALL_KINDS).map((k) => (
                              <option key={k} value={k}>
                                {plugin.tagLabels?.[k] ?? k}
                              </option>
                            ))}
                          </select>
                        </div>
                      )}

                      {/* Character */}
                      <div className="tl-field">
                        <label htmlFor={`tl-action-${act.id}-char`} className="tl-label">
                          {act.type === 'switch' ? '切换到' : '角色'}
                        </label>
                        <select
                          id={`tl-action-${act.id}-char`}
                          className="tl-select"
                          value={act.characterId}
                          disabled={act.type === 'damage'}
                          onChange={(e) =>
                            patchAction(act.id, 'timeline.action.char', (a) => ({
                              ...a,
                              characterId: e.target.value,
                            }))
                          }
                        >
                          {partyIds.map((cid) => (
                            <option key={cid} value={cid}>
                              {characterName(data, cid)}
                            </option>
                          ))}
                        </select>
                      </div>

                      {/* Start / End times */}
                      <TimeField
                        id={`tl-action-${act.id}-start`}
                        label="动作开始"
                        ownerLabel={`动作 ${act.id}`}
                        value={act.startMs}
                        unit={unit}
                        required
                        onInvalidChange={onInvalidChange}
                        onCommit={(ms) => {
                          if (ms === undefined) return;
                          patchAction(act.id, 'timeline.action.start', (a) =>
                            a.type === 'switch'
                              ? { ...a, startMs: ms, endMs: ms }
                              : { ...a, startMs: ms, endMs: Math.max(a.endMs, ms) },
                          );
                        }}
                      />

                      <TimeField
                        id={`tl-action-${act.id}-end`}
                        label="动作结束"
                        ownerLabel={`动作 ${act.id}`}
                        value={act.type === 'switch' ? act.startMs : act.endMs}
                        unit={unit}
                        required
                        readOnly={act.type === 'switch'}
                        validateMs={(ms) =>
                          ms < act.startMs ? '动作结束时间不能早于开始时间。' : undefined
                        }
                        help={
                          act.type === 'switch'
                            ? '切人动作的结束时间始终等于开始时间。'
                            : '与开始时间相同表示瞬时动作。'
                        }
                        onInvalidChange={onInvalidChange}
                        onCommit={(ms) => {
                          if (ms === undefined) return;
                          patchAction(act.id, 'timeline.action.end', (a) => ({ ...a, endMs: ms }));
                        }}
                      />
                    </div>

                    {/* Damage-specific fields */}
                    {act.type === 'damage' && (
                      <div className="tl-damage-fields">
                        {act.deletedStep ? (
                          <InvalidRefRepair
                            id={`tl-action-${act.id}-step`}
                            ownerLabel={`动作 ${act.id}`}
                            fieldLabel="对应轮换步骤"
                            formerId={act.deletedStep.formerId}
                            reason="原轮换步骤已被删除"
                            options={stepOptions}
                            onReselect={(val) => {
                              const sIdx = Number(val);
                              const targetStep = input.rotation.steps[sIdx];
                              if (!targetStep) return;
                              patchAction(act.id, 'timeline.action.reselectStep', (a) => {
                                if (a.type !== 'damage') return a;
                                const next: TimelineDamageAction = {
                                  ...a,
                                  stepIndex: sIdx,
                                  stepActionId: targetStep.action.id,
                                  occurrence: 0,
                                };
                                delete next.deletedStep;
                                return next;
                              });
                            }}
                            onDeleteOwner={() => onRequestDeleteAction(act.id, null)}
                            onAnnounce={onAnnounce}
                          />
                        ) : (
                          <div className="tl-form-grid">
                            <div className="tl-field">
                              <label htmlFor={`tl-action-${act.id}-step`} className="tl-label">
                                对应轮换步骤
                              </label>
                              <select
                                id={`tl-action-${act.id}-step`}
                                className="tl-select"
                                value={act.stepIndex ?? ''}
                                onChange={(e) => {
                                  const sIdx = Number(e.target.value);
                                  const targetStep = input.rotation.steps[sIdx];
                                  if (!targetStep) return;
                                  patchAction(act.id, 'timeline.action.step', (a) =>
                                    a.type === 'damage'
                                      ? {
                                          ...a,
                                          stepIndex: sIdx,
                                          stepActionId: targetStep.action.id,
                                          occurrence: 0,
                                        }
                                      : a,
                                  );
                                }}
                              >
                                {stepOptions.map((o) => (
                                  <option key={o.value} value={o.value}>
                                    {o.label}
                                  </option>
                                ))}
                              </select>
                            </div>

                            <div className="tl-field">
                              <label htmlFor={`tl-action-${act.id}-occ`} className="tl-label">
                                该步骤的第几次使用
                              </label>
                              <select
                                id={`tl-action-${act.id}-occ`}
                                className="tl-select"
                                value={act.occurrence}
                                onChange={(e) =>
                                  patchAction(act.id, 'timeline.action.occ', (a) =>
                                    a.type === 'damage'
                                      ? { ...a, occurrence: Number(e.target.value) }
                                      : a,
                                  )
                                }
                              >
                                {Array.from({ length: Math.max(step?.count ?? 1, act.occurrence + 1) }, (_, n) => (
                                  <option key={n} value={n}>
                                    第 {n + 1} 次 / 共 {step?.count ?? 1} 次
                                  </option>
                                ))}
                              </select>
                            </div>
                          </div>
                        )}

                        {/* Effect stack track binding */}
                        {act.deletedEffectTrack ? (
                          <InvalidRefRepair
                            id={`tl-action-${act.id}-track`}
                            ownerLabel={`动作 ${act.id}`}
                            fieldLabel="读取层数轨道"
                            formerId={act.deletedEffectTrack.formerId}
                            reason="原层数轨道已被删除"
                            options={trackBuffs.map((b) => ({ value: b.id, label: `${b.label}（${b.id}）` }))}
                            extraRemoveLabel="改用原步骤静态层数"
                            onReselect={(val) => {
                              patchAction(act.id, 'timeline.action.reselectTrack', (a) => {
                                if (a.type !== 'damage') return a;
                                const next: TimelineDamageAction = { ...a, effectStackTrackId: val };
                                delete next.deletedEffectTrack;
                                return next;
                              });
                            }}
                            onExtraRemove={() => {
                              patchAction(act.id, 'timeline.action.clearTrack', (a) => {
                                if (a.type !== 'damage') return a;
                                const next: TimelineDamageAction = { ...a };
                                delete next.deletedEffectTrack;
                                delete next.effectStackTrackId;
                                return next;
                              });
                              onAnnounce(`动作 ${act.id} 已改用原步骤静态层数。`);
                            }}
                            onDeleteOwner={() => onRequestDeleteAction(act.id, null)}
                            onAnnounce={onAnnounce}
                          />
                        ) : (
                          isEffectStep && (
                            <div className="tl-field">
                              <label htmlFor={`tl-action-${act.id}-track`} className="tl-label">
                                读取层数轨道（可选）
                              </label>
                              <select
                                id={`tl-action-${act.id}-track`}
                                className="tl-select"
                                value={act.effectStackTrackId ?? ''}
                                onChange={(e) => {
                                  const val = e.target.value;
                                  patchAction(act.id, 'timeline.action.track', (a) => {
                                    if (a.type !== 'damage') return a;
                                    const next: TimelineDamageAction = { ...a };
                                    if (val) next.effectStackTrackId = val;
                                    else delete next.effectStackTrackId;
                                    return next;
                                  });
                                }}
                              >
                                <option value="">不读取轨道（使用原步骤静态层数）</option>
                                {trackBuffs.map((b) => (
                                  <option key={b.id} value={b.id}>
                                    {b.label}（{b.id}）
                                  </option>
                                ))}
                              </select>
                            </div>
                          )
                        )}

                        {/* Hits section */}
                        <fieldset className="tl-fieldset">
                          <legend className="tl-legend">命中采样（{act.hits.length}）</legend>
                          {canSplit && (
                            <div className="tl-btn-row">
                              <button
                                type="button"
                                className="btn btn-ghost btn-sm"
                                aria-pressed={!isSplit}
                                onClick={() =>
                                  patchAction(act.id, 'timeline.action.singleHit', (a) =>
                                    a.type === 'damage'
                                      ? { ...a, hits: [{ id: 'h1', hitAtMs: a.startMs }] }
                                      : a,
                                  )
                                }
                              >
                                单次采样
                              </button>
                              <button
                                type="button"
                                className="btn btn-ghost btn-sm"
                                aria-pressed={isSplit}
                                onClick={() => {
                                  if (!skill) return;
                                  patchAction(act.id, 'timeline.action.splitHits', (a) =>
                                    a.type === 'damage'
                                      ? {
                                          ...a,
                                          hits: skill.hits.map((h, i) => ({
                                            id: `h${i + 1}`,
                                            hitLabel: h.label,
                                            hitAtMs: a.startMs,
                                          })),
                                        }
                                      : a,
                                  );
                                }}
                              >
                                拆分采样
                              </button>
                            </div>
                          )}
                          {isSplit && (
                            <p className="tl-help">
                              拆分后会为每段添加命中标签，结果不一定等于合并计算。
                            </p>
                          )}

                          {act.hits.map((hit) => (
                            <div key={hit.id} className="tl-hit-row">
                              <TimeField
                                id={`tl-action-${act.id}-hit-${hit.id}`}
                                label={hit.hitLabel ? `命中 ${hit.id}（${hit.hitLabel}）` : `命中时刻（${hit.id}）`}
                                ownerLabel={`动作 ${act.id}`}
                                value={hit.hitAtMs}
                                unit={unit}
                                clearable
                                help={
                                  hit.hitAtMs !== undefined && act.uncertain?.includes('hitTiming')
                                    ? `按你填写的 ${formatTimeValue(hit.hitAtMs, unit)} ${unit === 'ms' ? '毫秒' : '秒'} 计算（未核实）。`
                                    : hit.hitAtMs === undefined
                                      ? '留空时按统一设置处理（未核实）。'
                                      : undefined
                                }
                                onInvalidChange={onInvalidChange}
                                onCommit={(ms) =>
                                  patchAction(act.id, 'timeline.action.hitAt', (a) => {
                                    if (a.type !== 'damage') return a;
                                    return {
                                      ...a,
                                      hits: a.hits.map((h) => {
                                        if (h.id !== hit.id) return h;
                                        const next = { ...h };
                                        if (ms === undefined) delete next.hitAtMs;
                                        else next.hitAtMs = ms;
                                        return next;
                                      }),
                                    };
                                  })
                                }
                              />
                              {act.hits.length > 1 && (
                                <button
                                  type="button"
                                  className="btn btn-ghost btn-sm"
                                  aria-label={`删除动作 ${act.id} 的命中 ${hit.id}`}
                                  onClick={(e) => onRequestDeleteHit(act.id, hit.id, e.currentTarget)}
                                >
                                  删除命中
                                </button>
                              )}
                            </div>
                          ))}
                        </fieldset>

                        {/* Uncertain checkbox (hitTiming only) */}
                        <fieldset className="tl-fieldset">
                          <legend className="tl-legend">标记为未核实</legend>
                          <label className="tl-check-row">
                            <input
                              type="checkbox"
                              checked={Boolean(act.uncertain?.includes('hitTiming'))}
                              onChange={(e) =>
                                patchAction(act.id, 'timeline.action.uncertain', (a) => {
                                  if (a.type !== 'damage') return a;
                                  const next: TimelineDamageAction = { ...a };
                                  if (e.target.checked) next.uncertain = ['hitTiming'];
                                  else delete next.uncertain;
                                  return next;
                                })
                              }
                            />
                            <span>将命中时刻标记为未核实（计算仍使用你填写的值）</span>
                          </label>
                        </fieldset>
                      </div>
                    )}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

/* ---------- Buff Editor ---------- */

export function TimelineBuffsForm({
  timeline,
  input,
  data,
  modifiers,
  unit,
  expandedBuffId,
  onExpandBuff,
  onUpdateTimeline,
  onRequestDeleteBuff,
  onInvalidChange,
  onAnnounce,
}: {
  timeline: TimelineSpec;
  input: CalcInput;
  data: GameData;
  modifiers: Map<string, Modifier>;
  unit: TimelineUnit;
  expandedBuffId: string | null;
  onExpandBuff: (id: string | null) => void;
  onUpdateTimeline: (tag: string, fn: (tl: TimelineSpec) => TimelineSpec) => void;
  onRequestDeleteBuff: (buffId: Id, triggerEl: HTMLElement | null) => void;
  onInvalidChange: (fieldId: string, error: string | undefined) => void;
  onAnnounce: (msg: string) => void;
}) {
  const addBtnRef = useRef<HTMLButtonElement>(null);
  const allModifiers = [...modifiers.values()];
  const actionOptions = timeline.actions.map((a) => ({
    value: a.id,
    label: `${a.id} · ${actionLabel(a, data, input)}`,
  }));
  const stepOptions = input.rotation.steps.map((_, idx) => ({
    value: String(idx),
    label: stepLabel(data, input, idx),
  }));
  const partyIds = [input.main.characterId, ...input.teammates.map((t) => t.characterId)];

  const addBuff = (targetKind: 'existing' | 'track') => {
    const id = genId('buff', new Set(timeline.buffs.map((b) => b.id)));
    const firstMod = allModifiers[0];
    const next: TimelineBuffWindow = {
      id,
      label: targetKind === 'track' ? `效应层数轨 ${id}` : `新 Buff ${id}`,
      source: { kind: 'character', characterId: input.main.characterId },
      target:
        targetKind === 'track'
          ? { kind: 'track' }
          : { kind: 'existing', modifierId: firstMod?.id ?? 'mod-1', toggleMode: 'override' },
      trigger: {
        kind: 'window',
        startMs: 0,
        endMs: Math.min(Math.max(timeline.durationMs, 1000), 5000),
      },
      refresh: 'refresh',
      ...(targetKind === 'track' ? { stacking: { maxStacks: 10, increment: 1 }, decay: { kind: 'all' } } : {}),
    };
    onUpdateTimeline('timeline.buff.add', (tl) => ({ ...tl, buffs: [...tl.buffs, next] }));
    onExpandBuff(id);
    onAnnounce(`已新增 Buff「${next.label}」。`);
  };

  const patchBuff = (buffId: Id, tag: string, fn: (b: TimelineBuffWindow) => TimelineBuffWindow) => {
    onUpdateTimeline(tag, (tl) => ({
      ...tl,
      buffs: tl.buffs.map((b) => (b.id === buffId ? fn(b) : b)),
    }));
  };

  const renderEventMatch = (
    buff: TimelineBuffWindow,
    match: TimelineEventMatch,
    idPrefix: string,
    fieldLabel: string,
    onChangeMatch: (next: TimelineEventMatch) => void,
    extraRemoveLabel?: string,
    onExtraRemove?: () => void,
  ) => {
    const selectedAction = match.actionId
      ? timeline.actions.find((a) => a.id === match.actionId)
      : undefined;
    const hitOptions =
      selectedAction?.type === 'damage'
        ? selectedAction.hits.map((h) => ({
            value: h.id,
            label: h.hitLabel ? `${h.id} · ${h.hitLabel}` : h.id,
          }))
        : [];

    return (
      <div className="tl-match-box">
        <div className="tl-form-grid">
          <div className="tl-field">
            <label htmlFor={`${idPrefix}-event`} className="tl-label">
              事件
            </label>
            <select
              id={`${idPrefix}-event`}
              className="tl-select"
              value={match.event}
              onChange={(e) => {
                const ev = e.target.value as TimelineEventMatch['event'];
                const next: TimelineEventMatch = { ...match, event: ev };
                if (ev === 'switch') delete next.actionKind;
                if (ev !== 'hit') {
                  delete next.hitId;
                  delete next.deletedHit;
                }
                onChangeMatch(next);
              }}
            >
              <option value="start">动作开始</option>
              <option value="hit">命中</option>
              <option value="end">动作结束</option>
              <option value="switch">切换角色</option>
            </select>
          </div>

          {!match.deletedAction && (
            <div className="tl-field">
              <label htmlFor={`${idPrefix}-action`} className="tl-label">
                限定动作（可选）
              </label>
              <select
                id={`${idPrefix}-action`}
                className="tl-select"
                value={match.actionId ?? ''}
                onChange={(e) => {
                  const next: TimelineEventMatch = { ...match };
                  if (e.target.value) next.actionId = e.target.value;
                  else delete next.actionId;
                  delete next.hitId;
                  delete next.deletedHit;
                  onChangeMatch(next);
                }}
              >
                <option value="">不限动作</option>
                {actionOptions.map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.label}
                  </option>
                ))}
              </select>
            </div>
          )}

          {match.event === 'hit' && match.actionId && !match.deletedHit && !match.deletedAction && (
            <div className="tl-field">
              <label htmlFor={`${idPrefix}-hit`} className="tl-label">
                限定命中（可选）
              </label>
              <select
                id={`${idPrefix}-hit`}
                className="tl-select"
                value={match.hitId ?? ''}
                onChange={(e) => {
                  const next: TimelineEventMatch = { ...match };
                  if (e.target.value) next.hitId = e.target.value;
                  else delete next.hitId;
                  onChangeMatch(next);
                }}
              >
                <option value="">不限命中</option>
                {hitOptions.map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.label}
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>

        {match.deletedAction && (
          <InvalidRefRepair
            id={`${idPrefix}-action`}
            ownerLabel={`Buff「${buff.label}」`}
            fieldLabel={fieldLabel}
            formerId={match.deletedAction.formerId}
            reason="原限定动作已被删除"
            options={actionOptions}
            extraRemoveLabel={extraRemoveLabel}
            onExtraRemove={onExtraRemove}
            onReselect={(val) => {
              const next: TimelineEventMatch = { ...match, actionId: val };
              delete next.deletedAction;
              delete next.hitId;
              delete next.deletedHit;
              onChangeMatch(next);
            }}
            onDeleteOwner={() => onRequestDeleteBuff(buff.id, null)}
            onAnnounce={onAnnounce}
          />
        )}

        {match.deletedHit && (
          <InvalidRefRepair
            id={`${idPrefix}-hit`}
            ownerLabel={`Buff「${buff.label}」`}
            fieldLabel={`${fieldLabel} · 限定命中`}
            formerId={match.deletedHit.formerId}
            reason="原限定命中已被删除"
            options={hitOptions}
            extraRemoveLabel={extraRemoveLabel}
            onExtraRemove={onExtraRemove}
            onReselect={(val) => {
              const next: TimelineEventMatch = { ...match, hitId: val };
              delete next.deletedHit;
              onChangeMatch(next);
            }}
            onDeleteOwner={() => onRequestDeleteBuff(buff.id, null)}
            onAnnounce={onAnnounce}
          />
        )}
      </div>
    );
  };

  return (
    <section className="tl-subpanel" aria-labelledby="tl-buffs-heading">
      <div className="tl-subpanel-head">
        <h3 id="tl-buffs-heading" className="tl-subtitle">
          Buff 与层数轨道编辑（{timeline.buffs.length}）
        </h3>
        <div className="tl-btn-row">
          <button ref={addBtnRef} type="button" className="btn btn-sm" onClick={() => addBuff('existing')}>
            + 新增 Buff
          </button>
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => addBuff('track')}>
            + 新增层数轨道
          </button>
        </div>
      </div>

      <p className="tl-help">
        未被任何时间轴 Buff 控制的修饰器，仍按静态快照中的方式生效。受控制的修饰器在 Buff 未生效时不参与该次计算。
      </p>

      {timeline.buffs.length === 0 ? (
        <p className="tl-help">当前还没有时间轴 Buff。所有修饰器仍按静态快照设置生效。</p>
      ) : (
        <ul className="tl-item-list">
          {timeline.buffs.map((buff, idx) => {
            const isOpen = expandedBuffId === buff.id;
            const hasInvalid =
              (buff.target.kind === 'existing' && Boolean(buff.target.deletedStep)) ||
              (buff.trigger.kind === 'event' &&
                (Boolean(buff.trigger.on.deletedAction) || Boolean(buff.trigger.on.deletedHit))) ||
              Boolean(
                buff.endOn?.some(
                  (e) => e.kind === 'event' && (Boolean(e.on.deletedAction) || Boolean(e.on.deletedHit)),
                ),
              ) ||
              Boolean(buff.consume && (buff.consume.on.deletedAction || buff.consume.on.deletedHit));

            return (
              <li
                key={buff.id}
                id={`tl-buff-${buff.id}`}
                className={`tl-item-card${hasInvalid ? ' tl-invalid-card' : ''}`}
              >
                <div className="tl-item-head">
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm tl-item-toggle"
                    aria-expanded={isOpen}
                    onClick={() => onExpandBuff(isOpen ? null : buff.id)}
                  >
                    <span>{isOpen ? '▾' : '▸'}</span>
                    <strong>{buff.label}</strong>
                    <span className="chip">{SOURCE_KIND_LABEL[buff.source.kind]}</span>
                    {buff.target.kind === 'track' && <span className="chip">层数轨道</span>}
                    {hasInvalid && (
                      <span className="chip" data-tone="bad">
                        引用已失效
                      </span>
                    )}
                  </button>
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    aria-label={`删除 Buff「${buff.label}」`}
                    onClick={(e) => {
                      const fallbackFocus = () => {
                        const nextSibling = timeline.buffs[idx + 1] ?? timeline.buffs[idx - 1];
                        if (nextSibling) {
                          document.getElementById(`tl-buff-${nextSibling.id}`)?.querySelector('button')?.focus();
                        } else {
                          addBtnRef.current?.focus();
                        }
                      };
                      onRequestDeleteBuff(buff.id, e.currentTarget);
                      window.requestAnimationFrame(fallbackFocus);
                    }}
                  >
                    删除
                  </button>
                </div>

                {isOpen && (
                  <div className="tl-item-body">
                    <div className="tl-form-grid">
                      {/* Label */}
                      <div className="tl-field">
                        <label htmlFor={`tl-buff-${buff.id}-label`} className="tl-label">
                          Buff 名称 *
                        </label>
                        <input
                          id={`tl-buff-${buff.id}-label`}
                          type="text"
                          className="tl-input"
                          value={buff.label}
                          aria-required="true"
                          onChange={(e) =>
                            patchBuff(buff.id, 'timeline.buff.label', (b) => ({
                              ...b,
                              label: e.target.value,
                            }))
                          }
                        />
                      </div>

                      {/* Source kind */}
                      <div className="tl-field">
                        <label htmlFor={`tl-buff-${buff.id}-source`} className="tl-label">
                          来源
                        </label>
                        <select
                          id={`tl-buff-${buff.id}-source`}
                          className="tl-select"
                          value={buff.source.kind}
                          onChange={(e) => {
                            const kind = e.target.value as TimelineBuffWindow['source']['kind'];
                            patchBuff(buff.id, 'timeline.buff.source', (b) => {
                              if (kind === 'character')
                                return { ...b, source: { kind, characterId: input.main.characterId } };
                              if (kind === 'teammate')
                                return {
                                  ...b,
                                  source: {
                                    kind,
                                    characterId: input.teammates[0]?.characterId ?? input.main.characterId,
                                  },
                                };
                              if (kind === 'weapon')
                                return {
                                  ...b,
                                  source: {
                                    kind,
                                    characterId: input.main.characterId,
                                    weaponId: input.main.weaponId,
                                  },
                                };
                              if (kind === 'echo')
                                return {
                                  ...b,
                                  source: { kind, characterId: input.main.characterId, echoIndex: 0 },
                                };
                              if (kind === 'set')
                                return {
                                  ...b,
                                  source: {
                                    kind,
                                    characterId: input.main.characterId,
                                    setId: input.main.echoes[0]?.setId ?? '',
                                  },
                                };
                              if (kind === 'enemy') return { ...b, source: { kind: 'enemy' } };
                              return { ...b, source: { kind: 'manual' } };
                            });
                          }}
                        >
                          {Object.entries(SOURCE_KIND_LABEL).map(([k, lbl]) => (
                            <option key={k} value={k}>
                              {lbl}
                            </option>
                          ))}
                        </select>
                      </div>

                      {/* Target existing modifier */}
                      {buff.target.kind === 'existing' && (
                        <div className="tl-field">
                          <label htmlFor={`tl-buff-${buff.id}-mod`} className="tl-label">
                            作用修饰器
                          </label>
                          <select
                            id={`tl-buff-${buff.id}-mod`}
                            className="tl-select"
                            value={buff.target.modifierId}
                            onChange={(e) =>
                              patchBuff(buff.id, 'timeline.buff.mod', (b) =>
                                b.target.kind === 'existing'
                                  ? { ...b, target: { ...b.target, modifierId: e.target.value } }
                                  : b,
                              )
                            }
                          >
                            {allModifiers.map((m) => (
                              <option key={m.id} value={m.id}>
                                {m.label}（{m.id}）
                              </option>
                            ))}
                          </select>
                        </div>
                      )}

                      {buff.target.kind !== 'track' && (
                        <div className="tl-field">
                          <label htmlFor={`tl-buff-${buff.id}-togglemode`} className="tl-label">
                            与原步骤开关的关系
                          </label>
                          <select
                            id={`tl-buff-${buff.id}-togglemode`}
                            className="tl-select"
                            value={buff.target.toggleMode ?? 'require'}
                            onChange={(e) =>
                              patchBuff(buff.id, 'timeline.buff.toggleMode', (b) =>
                                b.target.kind === 'track'
                                  ? b
                                  : {
                                      ...b,
                                      target: {
                                        ...b.target,
                                        toggleMode: e.target.value as 'require' | 'override',
                                      },
                                    },
                              )
                            }
                          >
                            <option value="require">仍需原步骤开启（默认）</option>
                            <option value="override">由时间轴代替开关</option>
                          </select>
                        </div>
                      )}
                    </div>

                    {/* Target deletedStep repair */}
                    {buff.target.kind === 'existing' && buff.target.deletedStep && (
                      <InvalidRefRepair
                        id={`tl-buff-${buff.id}-target-step`}
                        ownerLabel={`Buff「${buff.label}」`}
                        fieldLabel="修饰器所在步骤"
                        formerId={buff.target.deletedStep.formerId}
                        reason="原轮换步骤已被删除"
                        options={stepOptions}
                        onReselect={(val) =>
                          patchBuff(buff.id, 'timeline.buff.reselectTargetStep', (b) => {
                            if (b.target.kind !== 'existing') return b;
                            const target = { ...b.target, stepIndex: Number(val) };
                            delete target.deletedStep;
                            return { ...b, target };
                          })
                        }
                        onDeleteOwner={() => onRequestDeleteBuff(buff.id, null)}
                        onAnnounce={onAnnounce}
                      />
                    )}

                    {/* Trigger fieldset */}
                    <fieldset className="tl-fieldset" aria-describedby={`tl-buff-${buff.id}-trig-help`}>
                      <legend className="tl-legend">{buff.label} · 生效时间与触发方式</legend>
                      <div className="tl-field">
                        <label htmlFor={`tl-buff-${buff.id}-trig-kind`} className="tl-label">
                          触发方式
                        </label>
                        <select
                          id={`tl-buff-${buff.id}-trig-kind`}
                          className="tl-select"
                          value={buff.trigger.kind}
                          onChange={(e) => {
                            const k = e.target.value as TimelineBuffWindow['trigger']['kind'];
                            patchBuff(buff.id, 'timeline.buff.trigKind', (b) => {
                              if (k === 'window') {
                                return {
                                  ...b,
                                  trigger: { kind: 'window', startMs: 0, endMs: Math.max(1000, Math.min(timeline.durationMs, 5000)) },
                                };
                              }
                              if (k === 'at') {
                                return { ...b, trigger: { kind: 'at', timesMs: [0], durationMs: 5000 } };
                              }
                              return {
                                ...b,
                                trigger: { kind: 'event', on: { event: 'start' }, durationMs: 5000 },
                              };
                            });
                          }}
                        >
                          <option value="window">指定起止时间（显式时间窗）</option>
                          <option value="at">指定多个触发时刻</option>
                          <option value="event">由事件触发</option>
                        </select>
                      </div>

                      {buff.trigger.kind === 'window' && (
                        <>
                          <p id={`tl-buff-${buff.id}-trig-help`} className="tl-help">
                            Buff 从开始时间起生效，到结束时间即失效。结束时间本身不再生效。
                          </p>
                          <div className="tl-form-grid">
                            <TimeField
                              id={`tl-buff-${buff.id}-win-start`}
                              label="开始时间（含）"
                              ownerLabel={`Buff「${buff.label}」`}
                              value={buff.trigger.startMs}
                              unit={unit}
                              required
                              onInvalidChange={onInvalidChange}
                              onCommit={(ms) => {
                                if (ms === undefined) return;
                                patchBuff(buff.id, 'timeline.buff.winStart', (b) =>
                                  b.trigger.kind === 'window'
                                    ? { ...b, trigger: { ...b.trigger, startMs: ms } }
                                    : b,
                                );
                              }}
                            />
                            <TimeField
                              id={`tl-buff-${buff.id}-win-end`}
                              label="结束时间（不含）"
                              ownerLabel={`Buff「${buff.label}」`}
                              value={buff.trigger.endMs}
                              unit={unit}
                              required
                              validateMs={(ms) =>
                                buff.trigger.kind === 'window' && ms <= buff.trigger.startMs
                                  ? 'Buff 结束时间必须晚于开始时间。'
                                  : undefined
                              }
                              extraError={
                                buff.trigger.endMs <= buff.trigger.startMs
                                  ? 'Buff 结束时间必须晚于开始时间。'
                                  : undefined
                              }
                              onInvalidChange={onInvalidChange}
                              onCommit={(ms) => {
                                if (ms === undefined) return;
                                patchBuff(buff.id, 'timeline.buff.winEnd', (b) =>
                                  b.trigger.kind === 'window'
                                    ? { ...b, trigger: { ...b.trigger, endMs: ms } }
                                    : b,
                                );
                              }}
                            />
                          </div>
                        </>
                      )}

                      {buff.trigger.kind === 'at' && (
                        <>
                          <p id={`tl-buff-${buff.id}-trig-help`} className="tl-help">
                            此 Buff 在多个指定时刻触发，请在表单中修改触发时刻和持续时间。
                          </p>
                          <div className="tl-form-grid">
                            <div className="tl-field">
                              <label htmlFor={`tl-buff-${buff.id}-at-times`} className="tl-label">
                                触发时刻（逗号分隔，单位：{unit === 'ms' ? '毫秒' : '秒'}）
                              </label>
                              <input
                                id={`tl-buff-${buff.id}-at-times`}
                                type="text"
                                className="tl-input num"
                                defaultValue={buff.trigger.timesMs.map((t) => formatTimeValue(t, unit)).join(', ')}
                                onBlur={(e) => {
                                  const parts = e.target.value
                                    .split(',')
                                    .map((s) => s.trim())
                                    .filter(Boolean);
                                  const parsed: Ms[] = [];
                                  for (const p of parts) {
                                    const r = parseTimeInput(p, unit);
                                    if (!r.ok) {
                                      onInvalidChange(`tl-buff-${buff.id}-at-times`, r.message);
                                      return;
                                    }
                                    parsed.push(r.ms);
                                  }
                                  if (parsed.length === 0) {
                                    onInvalidChange(`tl-buff-${buff.id}-at-times`, '请至少填写一个触发时刻。');
                                    return;
                                  }
                                  onInvalidChange(`tl-buff-${buff.id}-at-times`, undefined);
                                  patchBuff(buff.id, 'timeline.buff.atTimes', (b) =>
                                    b.trigger.kind === 'at'
                                      ? { ...b, trigger: { ...b.trigger, timesMs: parsed } }
                                      : b,
                                  );
                                }}
                              />
                            </div>
                            <TimeField
                              id={`tl-buff-${buff.id}-at-dur`}
                              label="每次持续时间"
                              ownerLabel={`Buff「${buff.label}」`}
                              value={buff.trigger.durationMs}
                              unit={unit}
                              required
                              validateMs={(ms) => (ms <= 0 ? '持续时间必须大于 0。' : undefined)}
                              onInvalidChange={onInvalidChange}
                              onCommit={(ms) => {
                                if (ms === undefined) return;
                                patchBuff(buff.id, 'timeline.buff.atDur', (b) =>
                                  b.trigger.kind === 'at'
                                    ? { ...b, trigger: { ...b.trigger, durationMs: ms } }
                                    : b,
                                );
                              }}
                            />
                          </div>
                        </>
                      )}

                      {buff.trigger.kind === 'event' && (
                        <>
                          <p id={`tl-buff-${buff.id}-trig-help`} className="tl-help">
                            此 Buff 由事件触发，请修改触发条件。延迟留空表示立即触发。
                          </p>
                          {renderEventMatch(
                            buff,
                            buff.trigger.on,
                            `tl-buff-${buff.id}-trigger`,
                            '触发条件',
                            (nextOn) =>
                              patchBuff(buff.id, 'timeline.buff.trigOn', (b) =>
                                b.trigger.kind === 'event'
                                  ? { ...b, trigger: { ...b.trigger, on: nextOn } }
                                  : b,
                              ),
                          )}
                          <div className="tl-form-grid">
                            <TimeField
                              id={`tl-buff-${buff.id}-ev-delay`}
                              label="延迟（可选）"
                              ownerLabel={`Buff「${buff.label}」`}
                              value={buff.trigger.delayMs}
                              unit={unit}
                              clearable
                              onInvalidChange={onInvalidChange}
                              onCommit={(ms) =>
                                patchBuff(buff.id, 'timeline.buff.evDelay', (b) => {
                                  if (b.trigger.kind !== 'event') return b;
                                  const trigger = { ...b.trigger };
                                  if (ms === undefined) delete trigger.delayMs;
                                  else trigger.delayMs = ms;
                                  return { ...b, trigger };
                                })
                              }
                            />
                            <TimeField
                              id={`tl-buff-${buff.id}-ev-dur`}
                              label="每次持续时间"
                              ownerLabel={`Buff「${buff.label}」`}
                              value={buff.trigger.durationMs}
                              unit={unit}
                              required
                              validateMs={(ms) => (ms <= 0 ? '持续时间必须大于 0。' : undefined)}
                              onInvalidChange={onInvalidChange}
                              onCommit={(ms) => {
                                if (ms === undefined) return;
                                patchBuff(buff.id, 'timeline.buff.evDur', (b) =>
                                  b.trigger.kind === 'event'
                                    ? { ...b, trigger: { ...b.trigger, durationMs: ms } }
                                    : b,
                                );
                              }}
                            />
                          </div>
                        </>
                      )}
                    </fieldset>

                    {/* Refresh fieldset */}
                    <fieldset className="tl-fieldset">
                      <legend className="tl-legend">重复触发时</legend>
                      <div className="tl-radio-group">
                        {[
                          { value: '', label: '未指定，按统一设置处理（未核实）' },
                          { value: 'refresh', label: '刷新并叠层' },
                          { value: 'independent', label: '各自独立计时' },
                          { value: 'ignore', label: '生效期间忽略' },
                        ].map((opt) => (
                          <label key={opt.value || 'unset'} className="tl-radio-row">
                            <input
                              type="radio"
                              name={`tl-buff-${buff.id}-refresh`}
                              value={opt.value}
                              checked={(buff.refresh ?? '') === opt.value}
                              onChange={() =>
                                patchBuff(buff.id, 'timeline.buff.refresh', (b) => {
                                  const next = { ...b };
                                  if (opt.value === '') delete next.refresh;
                                  else next.refresh = opt.value as TimelineBuffWindow['refresh'];
                                  return next;
                                })
                              }
                            />
                            <span>{opt.label}</span>
                          </label>
                        ))}
                      </div>
                    </fieldset>

                    {/* Stacking & Decay */}
                    {(buff.stacking || buff.target.kind === 'track') && (
                      <fieldset className="tl-fieldset">
                        <legend className="tl-legend">叠层与衰减</legend>
                        <div className="tl-form-grid">
                          <div className="tl-field">
                            <label htmlFor={`tl-buff-${buff.id}-maxstacks`} className="tl-label">
                              层数上限（层）
                            </label>
                            <input
                              id={`tl-buff-${buff.id}-maxstacks`}
                              type="text"
                              inputMode="numeric"
                              className="tl-input num"
                              value={buff.stacking?.maxStacks ?? 1}
                              onChange={(e) => {
                                const n = Number(e.target.value);
                                if (!Number.isInteger(n) || n < 1 || n > 99) return;
                                patchBuff(buff.id, 'timeline.buff.maxStacks', (b) => ({
                                  ...b,
                                  stacking: { maxStacks: n, increment: b.stacking?.increment ?? 1 },
                                }));
                              }}
                            />
                          </div>
                          <div className="tl-field">
                            <label htmlFor={`tl-buff-${buff.id}-inc`} className="tl-label">
                              每次触发增加（层）
                            </label>
                            <input
                              id={`tl-buff-${buff.id}-inc`}
                              type="text"
                              inputMode="numeric"
                              className="tl-input num"
                              value={buff.stacking?.increment ?? 1}
                              onChange={(e) => {
                                const n = Number(e.target.value);
                                if (!Number.isInteger(n) || n < 1 || n > 99) return;
                                patchBuff(buff.id, 'timeline.buff.inc', (b) => ({
                                  ...b,
                                  stacking: { maxStacks: b.stacking?.maxStacks ?? 1, increment: n },
                                }));
                              }}
                            />
                          </div>
                        </div>

                        <div className="tl-radio-group">
                          {[
                            { value: '', label: '未指定衰减，按统一设置处理（未核实）' },
                            { value: 'all', label: '到期全部清除' },
                            { value: 'perStack', label: '每层单独计时（仅各自独立计时）' },
                            { value: 'interval', label: '按间隔减少（仅刷新/忽略）' },
                          ].map((opt) => (
                            <label key={opt.value || 'unset'} className="tl-radio-row">
                              <input
                                type="radio"
                                name={`tl-buff-${buff.id}-decay`}
                                value={opt.value}
                                checked={(buff.decay?.kind ?? '') === opt.value}
                                onChange={() =>
                                  patchBuff(buff.id, 'timeline.buff.decay', (b) => {
                                    const next = { ...b };
                                    if (opt.value === '') delete next.decay;
                                    else if (opt.value === 'all') next.decay = { kind: 'all' };
                                    else if (opt.value === 'perStack') next.decay = { kind: 'perStack' };
                                    else next.decay = { kind: 'interval', intervalMs: 1000, amount: 1 };
                                    return next;
                                  })
                                }
                              />
                              <span>{opt.label}</span>
                            </label>
                          ))}
                        </div>
                      </fieldset>
                    )}

                    {/* Switch rule */}
                    <fieldset className="tl-fieldset">
                      <legend className="tl-legend">切人规则</legend>
                      <div className="tl-radio-group">
                        {[
                          { value: '', label: '未指定，按统一设置处理（未核实）' },
                          { value: 'keep', label: '切人时保留' },
                          { value: 'removeOnAnySwitch', label: '任何切人时移除' },
                          { value: 'removeOnLeave', label: '指定角色离场时移除' },
                        ].map((opt) => (
                          <label key={opt.value || 'unset'} className="tl-radio-row">
                            <input
                              type="radio"
                              name={`tl-buff-${buff.id}-switch`}
                              value={opt.value}
                              checked={(buff.switchRule?.mode ?? '') === opt.value}
                              onChange={() =>
                                patchBuff(buff.id, 'timeline.buff.switchRule', (b) => {
                                  const next = { ...b };
                                  if (opt.value === '') delete next.switchRule;
                                  else if (opt.value === 'removeOnLeave') {
                                    next.switchRule = { mode: 'removeOnLeave', characterId: partyIds[0] };
                                  } else {
                                    next.switchRule = {
                                      mode: opt.value as 'keep' | 'removeOnAnySwitch',
                                    };
                                  }
                                  return next;
                                })
                              }
                            />
                            <span>{opt.label}</span>
                          </label>
                        ))}
                      </div>
                    </fieldset>

                    {/* EndOn conditions */}
                    {buff.endOn && buff.endOn.length > 0 && (
                      <fieldset className="tl-fieldset">
                        <legend className="tl-legend">提前终止条件（{buff.endOn.length}）</legend>
                        {buff.endOn.map((cond, cIdx) => (
                          <div key={cIdx} className="tl-subcard">
                            {cond.kind === 'event' ? (
                              renderEventMatch(
                                buff,
                                cond.on,
                                `tl-buff-${buff.id}-endOn-${cIdx}`,
                                `提前终止 #${cIdx + 1}`,
                                (nextOn) =>
                                  patchBuff(buff.id, 'timeline.buff.endOn', (b) => ({
                                    ...b,
                                    endOn: b.endOn?.map((e, i) =>
                                      i === cIdx ? { kind: 'event', on: nextOn } : e,
                                    ),
                                  })),
                                '移除此终止条件',
                                () =>
                                  patchBuff(buff.id, 'timeline.buff.removeEndOn', (b) => {
                                    const nextEnd = (b.endOn ?? []).filter((_, i) => i !== cIdx);
                                    const next = { ...b };
                                    if (nextEnd.length === 0) delete next.endOn;
                                    else next.endOn = nextEnd;
                                    return next;
                                  }),
                              )
                            ) : (
                              <TimeField
                                id={`tl-buff-${buff.id}-endOn-${cIdx}-at`}
                                label={`提前终止时刻 #${cIdx + 1}`}
                                ownerLabel={`Buff「${buff.label}」`}
                                value={cond.atMs}
                                unit={unit}
                                required
                                onInvalidChange={onInvalidChange}
                                onCommit={(ms) => {
                                  if (ms === undefined) return;
                                  patchBuff(buff.id, 'timeline.buff.endOnAt', (b) => ({
                                    ...b,
                                    endOn: b.endOn?.map((e, i) =>
                                      i === cIdx ? { kind: 'at', atMs: ms } : e,
                                    ),
                                  }));
                                }}
                              />
                            )}
                          </div>
                        ))}
                      </fieldset>
                    )}

                    {/* Consume condition */}
                    {buff.consume && (
                      <fieldset className="tl-fieldset">
                        <legend className="tl-legend">命中消耗</legend>
                        {renderEventMatch(
                          buff,
                          buff.consume.on,
                          `tl-buff-${buff.id}-consume`,
                          '命中消耗条件',
                          (nextOn) =>
                            patchBuff(buff.id, 'timeline.buff.consumeOn', (b) =>
                              b.consume ? { ...b, consume: { ...b.consume, on: nextOn } } : b,
                            ),
                          '移除命中消耗',
                          () =>
                            patchBuff(buff.id, 'timeline.buff.removeConsume', (b) => {
                              const next = { ...b };
                              delete next.consume;
                              return next;
                            }),
                        )}
                      </fieldset>
                    )}

                    {/* Uncertain checkboxes (4 buff-only kinds; never hitTiming) */}
                    <fieldset className="tl-fieldset">
                      <legend className="tl-legend">标记为未核实</legend>
                      <p className="tl-help">
                        即使已经填写，如果你不确定这项规则，可以标记为未核实。计算仍使用你填写的值。
                      </p>
                      <div className="tl-check-group">
                        {(
                          [
                            ['refresh', '重复触发规则'],
                            ['decay', '叠层衰减规则'],
                            ['switch', '切人保留规则'],
                            ['consume', '消耗时机规则'],
                          ] as const
                        ).map(([k, lbl]) => {
                          const checked = Boolean(buff.uncertain?.includes(k));
                          return (
                            <label key={k} className="tl-check-row">
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={(e) =>
                                  patchBuff(buff.id, 'timeline.buff.uncertain', (b) => {
                                    const cur = new Set(b.uncertain ?? []);
                                    if (e.target.checked) cur.add(k);
                                    else cur.delete(k);
                                    const next = { ...b };
                                    if (cur.size === 0) delete next.uncertain;
                                    else next.uncertain = [...cur];
                                    return next;
                                  })
                                }
                              />
                              <span>{lbl}</span>
                            </label>
                          );
                        })}
                      </div>
                    </fieldset>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
