// Rotation editor: create, edit, duplicate, reorder (drag or keyboard), bulk
// select, search, filter and sort. Every mutation is live and undoable.

import { useState } from 'react';
import { getCatalogued } from '../catalog';
import type { CalcMode, CalcResult, GamePlugin } from '../engine';
import type { CalcInput, GameData, RotationStep } from '../schema/types';
import { Field, Icon, Select, Stepper } from './controls';
import { fmtInt, uniqueLevels } from './lib';
import { UNPUBLISHED_STATUS } from './unpublished';

export type SortKey = 'order' | 'damage' | 'name';

export interface RotationActions {
  focus: (index: number) => void;
  select: (index: number, on: boolean) => void;
  selectAll: (indices: number[]) => void;
  clearSelection: () => void;
  add: () => void;
  duplicate: (indices: number[]) => void;
  remove: (indices: number[]) => void;
  move: (from: number, to: number) => void;
  patchStep: (index: number, patch: Partial<RotationStep>, tag: string) => void;
  patchAction: (index: number, patch: Partial<RotationStep['action']>, tag: string) => void;
}

function StepEditor({
  data,
  plugin,
  input,
  index,
  actions,
}: {
  data: GameData;
  plugin: GamePlugin;
  input: CalcInput;
  index: number;
  actions: RotationActions;
}) {
  const step = input.rotation.steps[index];
  const character = getCatalogued(data.characters, input.main.characterId);
  if (!step || !character) return null;
  const skill = character.skills.find((s) => s.id === step.action.skillId);
  const hits = skill?.hits ?? [];
  const levels = skill ? uniqueLevels(hits.map((h) => h.mv)) : [];
  const levelOptions = (levels.includes(step.action.skillLevel) ? levels : [...levels, step.action.skillLevel])
    .sort((a, b) => a - b)
    .map((l) => ({ value: String(l), label: `${l} 级` }));

  return (
    <div className="step-editor">
      <Field label="技能">
        <Select
          label={`第 ${index + 1} 步技能`}
          value={skill ? step.action.skillId ?? '' : ''}
          options={skill
            ? character.skills.map((s) => ({ value: s.id, label: s.name }))
            : [{ value: '', label: '选择已入库技能' }, ...character.skills.map((s) => ({ value: s.id, label: s.name }))]}
          onChange={(v) => {
            if (v === '') return;
            const next = character.skills.find((s) => s.id === v);
            if (step.action.effectId !== undefined) {
              const rest = { ...step.action };
              delete rest.effectId;
              delete rest.stacks;
              actions.patchStep(
                index,
                { action: { ...rest, skillId: v, hitLabel: next?.hits[0]?.label } },
                `step${index}.skill`,
              );
              return;
            }
            actions.patchAction(index, { skillId: v, hitLabel: next?.hits[0]?.label }, `step${index}.skill`);
          }}
        />
      </Field>
      <Field label="段">
        <Select
          label={`第 ${index + 1} 步段`}
          value={step.action.hitLabel ?? '__all'}
          options={[{ value: '__all', label: '全部段合计' }, ...hits.map((h) => ({ value: h.label, label: plugin.hitLabels?.[h.label] ?? h.label }))]}
          onChange={(v) => actions.patchAction(index, { hitLabel: v === '__all' ? undefined : v }, `step${index}.hit`)}
        />
      </Field>
      <Field label="技能等级" hint={levels.length <= 1 ? '数据仅录入该等级' : undefined}>
        <Select
          label={`第 ${index + 1} 步技能等级`}
          value={String(step.action.skillLevel)}
          options={levelOptions}
          onChange={(v) => actions.patchAction(index, { skillLevel: Number(v) }, `step${index}.level`)}
        />
      </Field>
      <Field label="次数">
        <Stepper
          label={`第 ${index + 1} 步次数`}
          min={0}
          max={100000}
          value={step.count}
          onChange={(v) => actions.patchStep(index, { count: v }, `step${index}.count`)}
        />
      </Field>
    </div>
  );
}

export function RotationEditor({
  data,
  plugin,
  input,
  result,
  mode,
  focus,
  selected,
  actions,
}: {
  data: GameData;
  plugin: GamePlugin;
  input: CalcInput;
  result: CalcResult;
  mode: CalcMode;
  focus: number;
  selected: Set<number>;
  actions: RotationActions;
}) {
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState<SortKey>('order');
  const [typeFilter, setTypeFilter] = useState('all');
  const [editing, setEditing] = useState<number | null>(null);
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const [dropTarget, setDropTarget] = useState<{ index: number; after: boolean } | null>(null);

  const character = getCatalogued(data.characters, input.main.characterId);
  const skillOf = (s: RotationStep) => character?.skills.find((x) => x.id === s.action.skillId);
  const effectOf = (s: RotationStep) => {
    if (s.action.effectId === undefined) return undefined;
    const effect = getCatalogued(data.effects, s.action.effectId);
    return effect?.mechanism === 'effect' ? effect : undefined;
  };
  const nameOf = (s: RotationStep) => skillOf(s)?.name ?? effectOf(s)?.name ?? UNPUBLISHED_STATUS;
  const hitOf = (s: RotationStep) =>
    s.action.hitLabel === undefined ? '全部段' : plugin.hitLabels?.[s.action.hitLabel] ?? s.action.hitLabel;
  const types = [...new Set((character?.skills ?? []).map((s) => s.dmgType))];

  const all = input.rotation.steps.map((step, index) => ({ step, index }));
  const q = query.trim().toLowerCase();
  let visible = all.filter(({ step }) => {
    if (typeFilter !== 'all' && skillOf(step)?.dmgType !== typeFilter) return false;
    if (q === '') return true;
    return `${nameOf(step)} ${hitOf(step)} ${step.action.hitLabel ?? ''} ${step.action.skillId ?? ''}`.toLowerCase().includes(q);
  });
  if (sort === 'damage') {
    visible = [...visible].sort(
      (a, b) => (result.steps[b.index]?.single[mode] ?? 0) - (result.steps[a.index]?.single[mode] ?? 0),
    );
  } else if (sort === 'name') {
    visible = [...visible].sort((a, b) => nameOf(a.step).localeCompare(nameOf(b.step), 'zh-CN'));
  }

  const reorderable = sort === 'order' && q === '' && typeFilter === 'all';
  const visibleIndices = visible.map((v) => v.index);
  const allSelected = visibleIndices.length > 0 && visibleIndices.every((i) => selected.has(i));

  const finishDrop = () => {
    if (dragIndex !== null && dropTarget !== null) {
      const to = dropTarget.after ? dropTarget.index + 1 : dropTarget.index;
      const adjusted = to > dragIndex ? to - 1 : to;
      if (adjusted !== dragIndex) actions.move(dragIndex, adjusted);
    }
    setDragIndex(null);
    setDropTarget(null);
  };

  return (
    <section className="panel reveal reveal-4" id="rotation" aria-labelledby="rotation-title">
      <header className="panel-head">
        <span className="panel-index">02</span>
        <h2 className="panel-title" id="rotation-title">轮次</h2>
        <span className="spacer" />
        <span className="eyebrow">{input.rotation.steps.length} STEPS</span>
      </header>

      <div className="toolbar">
        <span className="search">
          <Icon name="search" className="search-icon" />
          <input
            className="input"
            name="rotation-search"
            type="search"
            value={query}
            placeholder="搜索技能或段…"
            aria-label="搜索轮次步骤"
            onChange={(e) => setQuery(e.target.value)}
          />
        </span>
        <Select
          label="按结算类型筛选"
          value={typeFilter}
          options={[{ value: 'all', label: '全部类型' }, ...types.map((t) => ({ value: t, label: plugin.tagLabels[t] ?? t }))]}
          onChange={setTypeFilter}
        />
        <Select
          label="排序方式"
          value={sort}
          options={[
            { value: 'order', label: '按顺序' },
            { value: 'damage', label: '按伤害' },
            { value: 'name', label: '按名称' },
          ]}
          onChange={(v) => setSort(v as SortKey)}
        />
        <button type="button" className="btn btn-primary btn-sm" onClick={actions.add}>
          <Icon name="plus" /> 新增步骤
        </button>
      </div>

      {selected.size > 0 && (
        <div className="bulkbar" role="region" aria-label="批量操作">
          <Icon name="check" />
          <span>
            已选 <span className="num">{selected.size}</span> 项
          </span>
          <span className="spacer" />
          <button type="button" className="btn btn-sm" onClick={() => actions.duplicate([...selected])}>
            <Icon name="copy" /> 复制
          </button>
          <button type="button" className="btn btn-danger btn-sm" onClick={() => actions.remove([...selected])}>
            <Icon name="trash" /> 删除
          </button>
          <button type="button" className="btn btn-ghost btn-sm" onClick={actions.clearSelection}>
            取消选择
          </button>
        </div>
      )}

      <div className="row row-wrap tiny muted rotation-hint">
        <label className="row check-all">
          <input
            type="checkbox"
            className="step-check"
            checked={allSelected}
            aria-label="全选当前可见步骤"
            onChange={(e) => (e.target.checked ? actions.selectAll(visibleIndices) : actions.clearSelection())}
          />
          全选
        </label>
        <span>{reorderable ? '拖动左侧把手可重新排序，或用 ↑ ↓ 按钮。' : '筛选或排序生效时暂不支持拖动排序。'}</span>
      </div>

      {visible.length === 0 ? (
        <p className="empty">
          {input.rotation.steps.length === 0 ? '轮次为空。新增一个步骤开始计算。' : '没有匹配的步骤。换个关键词或清除筛选。'}
        </p>
      ) : (
        <ul className="step-list" aria-label="轮次步骤">
          {visible.map(({ step, index }) => {
            const skill = skillOf(step);
            const sr = result.steps[index];
            const invalid = result.ok && sr === undefined;
            return (
              <li
                key={`${step.action.id}-${index}`}
                className="step"
                data-focus={focus === index}
                data-selected={selected.has(index)}
                data-dragging={dragIndex === index}
                data-dropbefore={dropTarget?.index === index && !dropTarget.after}
                data-dropafter={dropTarget?.index === index && dropTarget.after}
                data-invalid={invalid || (result.ok === false && result.issues.some((i) => i.level === 'error'))}
                draggable={reorderable}
                onDragStart={(e) => {
                  setDragIndex(index);
                  e.dataTransfer.effectAllowed = 'move';
                  e.dataTransfer.setData('text/plain', String(index));
                }}
                onDragOver={(e) => {
                  if (!reorderable || dragIndex === null) return;
                  e.preventDefault();
                  const rect = e.currentTarget.getBoundingClientRect();
                  const after = e.clientY > rect.top + rect.height / 2;
                  setDropTarget({ index, after });
                }}
                onDragLeave={() => setDropTarget((t) => (t?.index === index ? null : t))}
                onDrop={(e) => {
                  e.preventDefault();
                  finishDrop();
                }}
                onDragEnd={() => {
                  setDragIndex(null);
                  setDropTarget(null);
                }}
                onClick={() => actions.focus(index)}
              >
                <span className="step-grip" aria-hidden="true">
                  <Icon name="grip" />
                </span>
                <input
                  type="checkbox"
                  className="step-check"
                  checked={selected.has(index)}
                  aria-label={`选择第 ${index + 1} 步`}
                  onClick={(e) => e.stopPropagation()}
                  onChange={(e) => actions.select(index, e.target.checked)}
                />
                <span className="step-body">
                  <span className="step-title">
                    <span className="num step-index">{String(index + 1).padStart(2, '0')}</span>
                    <span className="step-name">{nameOf(step)}</span>
                    <span className="step-hit">{hitOf(step)}</span>
                  </span>
                  <span className="step-meta">
                    <span>×{step.count}</span>
                    <span>Lv{step.action.skillLevel}</span>
                    <span>{step.toggles.length} 项增益</span>
                    {skill && <span>{plugin.tagLabels[skill.dmgType] ?? skill.dmgType}</span>}
                  </span>
                </span>
                {character ? (
                  <span className="step-damage">
                    <span className="step-damage-value">{sr ? fmtInt(sr.single[mode]) : '—'}</span>
                    <span className="step-damage-sub">
                      {sr && step.count !== 1 ? `合计 ${fmtInt(sr[mode])}` : '单段'}
                    </span>
                  </span>
                ) : null}
                <span className="step-tools" onClick={(e) => e.stopPropagation()}>
                  <button
                    type="button"
                    className="btn btn-ghost btn-icon btn-sm"
                    aria-label={`编辑第 ${index + 1} 步`}
                    aria-expanded={editing === index}
                    onClick={() => {
                      actions.focus(index);
                      setEditing(editing === index ? null : index);
                    }}
                  >
                    <Icon name="chevron" />
                  </button>
                  <button
                    type="button"
                    className="btn btn-ghost btn-icon btn-sm"
                    aria-label={`上移第 ${index + 1} 步`}
                    disabled={index === 0}
                    onClick={() => actions.move(index, index - 1)}
                  >
                    <Icon name="up" />
                  </button>
                  <button
                    type="button"
                    className="btn btn-ghost btn-icon btn-sm"
                    aria-label={`下移第 ${index + 1} 步`}
                    disabled={index === input.rotation.steps.length - 1}
                    onClick={() => actions.move(index, index + 1)}
                  >
                    <Icon name="down" />
                  </button>
                  <button
                    type="button"
                    className="btn btn-ghost btn-icon btn-sm"
                    aria-label={`复制第 ${index + 1} 步`}
                    onClick={() => actions.duplicate([index])}
                  >
                    <Icon name="copy" />
                  </button>
                  <button
                    type="button"
                    className="btn btn-ghost btn-icon btn-sm btn-danger"
                    aria-label={`删除第 ${index + 1} 步`}
                    onClick={() => actions.remove([index])}
                  >
                    <Icon name="trash" />
                  </button>
                </span>
                {editing === index && <StepEditor data={data} plugin={plugin} input={input} index={index} actions={actions} />}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}