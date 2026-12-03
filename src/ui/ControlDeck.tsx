// The permanent control deck. Every control applies to the focused rotation step
// and recalculates immediately; nothing here is hidden behind a settings modal.

import { getCatalogued } from '../catalog';
import type { GamePlugin } from '../engine';
import type { CalcInput, GameData } from '../schema/types';
import { Field, Icon, Select, Slider, Stepper, Switch } from './controls';
import { deriveStacks, deriveToggleGroups, elementTags, fmtPct } from './lib';
import { UNPUBLISHED_STATUS } from './unpublished';

export interface SavedView {
  id: string;
  name: string;
  input: CalcInput;
}

export function ControlDeck({
  plugin,
  data,
  input,
  focus,
  matchNameType,
  views,
  onPolicy,
  onStack,
  onToggle,
  onEnemyLevel,
  onEnemyRes,
  onMatchNameType,
  onClearStep,
  onApplyAll,
  onRandomize,
  onLoadPreset,
  onLoadView,
  onSaveView,
  onDeleteView,
}: {
  plugin: GamePlugin;
  data: GameData;
  input: CalcInput;
  focus: number;
  matchNameType: boolean;
  views: SavedView[];
  onPolicy: (key: string, value: string, tag: string) => void;
  onStack: (id: string, count: number, tag: string) => void;
  onToggle: (toggleId: string, tag: string) => void;
  onEnemyLevel: (v: number) => void;
  onEnemyRes: (element: string, v: number) => void;
  onMatchNameType: (v: boolean) => void;
  onClearStep: () => void;
  onApplyAll: () => void;
  onRandomize: () => void;
  onLoadPreset: (id: string) => void;
  onLoadView: (id: string) => void;
  onSaveView: () => void;
  onDeleteView: (id: string) => void;
}) {
  const step = input.rotation.steps[focus];
  const togglesOn = new Set(step?.toggles ?? []);
  const stacks = deriveStacks(plugin, data, input);
  const groups = deriveToggleGroups(plugin, data, input);
  const elements = elementTags(plugin);
  const character = getCatalogued(data.characters, input.main.characterId);
  const presets = plugin.presets?.(data) ?? [];
  const policies = input.policies ?? {};
  const activeCount = groups.reduce((a, g) => a + g.items.filter((i) => togglesOn.has(i.id)).length, 0);
  const totalToggles = groups.reduce((a, g) => a + g.items.length, 0);

  return (
    <section className="panel reveal reveal-3" id="deck" aria-labelledby="deck-title">
      <header className="panel-head">
        <span className="panel-index">03</span>
        <h2 className="panel-title" id="deck-title">控制台</h2>
        <span className="spacer" />
        <span className="eyebrow">LIVE</span>
      </header>

      <p className="tiny muted deck-target">
        作用于第 <span className="num">{focus + 1}</span> 步
        {step && character ? ` · ${character.skills.find((s) => s.id === step.action.skillId)?.name ?? UNPUBLISHED_STATUS}` : ''}
        {' · '}
        <span className="num">{activeCount}</span>/<span className="num">{totalToggles}</span> 项增益开启
      </p>

      <div className="deck-body">
      <div className="deck-group">
        <span className="deck-group-title"><span className="deck-dot" /> 结算口径</span>
        <div className="stack">
          {(plugin.policyChoices ?? []).map((p) => (
            <Field key={p.key} label={p.label}>
              <Select
                label={p.label}
                value={String(policies[p.key] ?? p.options[0]?.value ?? '')}
                options={p.options}
                onChange={(v) => onPolicy(p.key, v, `policy.${p.key}`)}
              />
            </Field>
          ))}
          <Switch
            label="同时按技能名称类型匹配增益"
            meta="F19 · 默认只匹配结算类型与属性"
            checked={matchNameType}
            onChange={onMatchNameType}
          />
        </div>
      </div>

      <div className="deck-group">
        <span className="deck-group-title"><span className="deck-dot" /> 层数</span>
        <div className="stack">
          {stacks.length === 0 && <span className="tiny muted">当前构筑没有可叠层的增益。</span>}
          {stacks.map((s) => (
            <Field key={s.id} label={s.label} value={`${s.value} / ${s.max}`}>
              <Slider
                label={s.label}
                min={0}
                max={s.max}
                step={1}
                value={s.value}
                accentSlot={s.slot}
                onChange={(v) => onStack(s.id, v, `stacks.${s.id}`)}
              />
            </Field>
          ))}
        </div>
      </div>

      <div className="deck-group">
        <span className="deck-group-title"><span className="deck-dot" /> 敌方</span>
        <div className="stack">
          <Field label="敌人等级" value={`${input.enemy.level}`}>
            <Stepper label="敌人等级" min={1} max={200} value={input.enemy.level} onChange={onEnemyLevel} />
          </Field>
          {elements.map((tag) => {
            const key = tag.slice('element:'.length);
            const value = input.enemy.res[key] ?? 0;
            return (
              <Field
                key={tag}
                label={`${plugin.tagLabels[tag] ?? key} 抗性`}
                value={fmtPct(value)}
                hint={value >= 0.8 ? '高抗性段公式未核实（F16）' : undefined}
              >
                <Slider
                  label={`${plugin.tagLabels[tag] ?? key} 抗性`}
                  min={-0.5}
                  max={1.5}
                  step={0.05}
                  value={value}
                  accentSlot={7}
                  format={(v) => fmtPct(v)}
                  onChange={(v) => onEnemyRes(key, Math.round(v * 100) / 100)}
                />
              </Field>
            );
          })}
        </div>
      </div>

      <div className="deck-group">
        <span className="deck-group-title"><span className="deck-dot" /> 增益开关</span>
        <div className="deck-scroll">
          {groups.map((g) => (
            <div className="deck-subgroup" key={g.key} data-slot={g.slot}>
              <span className="deck-subtitle">
                <span className="deck-dot" /> {g.label}
                <span className="num tiny muted">
                  {g.items.filter((i) => togglesOn.has(i.id)).length}/{g.items.length}
                </span>
              </span>
              {g.items.map((item) => (
                <Switch
                  key={item.id}
                  label={item.label}
                  meta={item.shared > 1 ? `${item.shared} 条记录共用此开关` : item.target}
                  checked={togglesOn.has(item.id)}
                  onChange={() => onToggle(item.id, `toggle.${item.id}`)}
                />
              ))}
            </div>
          ))}
        </div>
      </div>

      <div className="deck-group">
        <span className="deck-group-title"><span className="deck-dot" /> 视图</span>
        <div className="stack">
          <div className="row row-wrap">
            {presets.map((p) => (
              <button key={p.id} type="button" className="btn btn-ghost btn-sm" onClick={() => onLoadPreset(p.id)}>
                <Icon name="layers" /> {p.label}
              </button>
            ))}
          </div>
          <button type="button" className="btn btn-sm" onClick={onSaveView}>
            <Icon name="save" /> 保存当前为新视图
          </button>
          {views.length > 0 && (
            <ul className="view-list">
              {views.map((v) => (
                <li className="view-row" key={v.id}>
                  <button type="button" className="view-load" onClick={() => onLoadView(v.id)}>
                    <Icon name="chevron" />
                    <span className="view-name">{v.name}</span>
                    <span className="num tiny muted">{v.input.rotation.steps.length} 步</span>
                  </button>
                  <button
                    type="button"
                    className="btn btn-ghost btn-icon btn-sm"
                    aria-label={`删除视图 ${v.name}`}
                    onClick={() => onDeleteView(v.id)}
                  >
                    <Icon name="trash" />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>

      <div className="deck-group">
        <span className="deck-group-title"><span className="deck-dot" /> 动作</span>
        <div className="row row-wrap">
          <button type="button" className="btn btn-sm" onClick={onClearStep}>
            <Icon name="reset" /> 清空本步增益
          </button>
          <button type="button" className="btn btn-sm" onClick={onApplyAll}>
            <Icon name="layers" /> 套用到全部步骤
          </button>
          <button type="button" className="btn btn-sm" onClick={onRandomize}>
            <Icon name="dice" /> 随机条件
          </button>
        </div>
      </div>
      </div>
    </section>
  );
}