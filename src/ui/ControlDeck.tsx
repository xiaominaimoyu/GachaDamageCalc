// The permanent control deck. Every control applies to the focused rotation step
// and recalculates immediately; nothing here is hidden behind a settings modal.

import { getCatalogued } from '../catalog';
import type { GamePlugin } from '../engine';
import type { CalcInput, GameData } from '../schema/types';
import { Field, Icon, Select, Slider, Stepper, Switch } from './controls';
import { ConvertGroup, EnemyTierField, HarmonyGroup } from './InputGroups';
import { INPUT_CONFIG } from './inputConfig';
import { collectGates, fill, gateLines, tierModel } from './inputModel';
import type { ConvertReport } from './inputModel';
import { deriveStacks, deriveToggleGroups, elementTags, fmtPct } from './lib';
import { PolicyPanel, visiblePolicyPanels } from './PolicyPanel';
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
  converts = [],
  onPolicy,
  onPolicyNumber,
  onPolicyClear,
  onStack,
  onToggle,
  onEnemyLevel,
  onEnemyTier,
  onEnemyRes,
  onOpenConvert,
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
  /** Read-only convert status of the focused step; empty when the build has none. */
  converts?: ConvertReport[];
  onPolicy: (key: string, value: string, tag: string) => void;
  /** A numeric policy; `undefined` removes the key. */
  /** Removes the given policy keys (used by conditional policy panels to restore defaults). */
  onPolicyClear?: (keys: readonly string[], tag: string) => void;
  onPolicyNumber: (key: string, value: number | undefined, tag: string) => void;
  onStack: (id: string, count: number, tag: string) => void;
  onToggle: (toggleId: string, tag: string) => void;
  onEnemyLevel: (v: number) => void;
  onEnemyTier: (v: number | undefined) => void;
  onOpenConvert: (zoneKey: string, modifierId: string) => void;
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
  const effectId = step?.action.effectId;
  const effect = effectId !== undefined ? getCatalogued(data.effects, effectId) : undefined;
  const stepName =
    effectId !== undefined
      ? effect?.mechanism === 'effect'
        ? effect.name
        : undefined
      : character?.skills.find((s) => s.id === step?.action.skillId)?.name;
  const presets = plugin.presets?.(data) ?? [];
  const policies = input.policies ?? {};
  const activeCount = groups.reduce((a, g) => a + g.items.filter((i) => togglesOn.has(i.id)).length, 0);
  const totalToggles = groups.reduce((a, g) => a + g.items.length, 0);

  const inputs = plugin.inputs;
  const candidates = [...plugin.collectModifiers(input, data), ...input.customModifiers, ...(input.enemy.extra ?? [])];
  const gates = inputs?.stackGate ? collectGates(candidates) : [];
  const tiers = inputs?.enemyTier ? tierModel(data, input) : undefined;
  const harmony = inputs?.harmony;
  const showHarmony =
    harmony !== undefined &&
    (INPUT_CONFIG.harmonyAlwaysShown ||
      policies[harmony.ampKey] !== undefined ||
      policies[harmony.respondersKey] !== undefined);
  // A gate on a source that has no slider (counted as present = 1) is explained on its switch.
  const gateNotes = new Map<string, string>();
  if (inputs?.stackGate) {
    for (const source of candidates) {
      if (source.stacks || source.toggle === undefined) continue;
      const counts = [...new Set(gates.filter((g) => g.sourceId === source.id).map((g) => g.count))].sort((a, b) => a - b);
      if (counts.length === 0) continue;
      gateNotes.set(source.toggle, counts.map((count) => fill(inputs.stackGate!.noSlider, { count })).join(' '));
    }
  }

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
        {step && character ? ` · ${stepName ?? UNPUBLISHED_STATUS}` : ''}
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

      {visiblePolicyPanels(inputs?.policyPanels, input, data).map((panel) => (
        <PolicyPanel
          key={panel.id}
          spec={panel}
          policies={input.policies}
          onChange={(key, value) => onPolicy(key, value, `policy.${key}`)}
          onClear={(keys) => {
            if (onPolicyClear) onPolicyClear(keys, `policy.${panel.id}.reset`);
            else for (const key of keys) onPolicyNumber(key, undefined, `policy.${key}`);
          }}
        />
      ))}

      {showHarmony && harmony && (
        <HarmonyGroup
          spec={harmony}
          policies={input.policies}
          onValue={(key, value) => onPolicyNumber(key, value, `policy.${key}`)}
        />
      )}

      <div className="deck-group">
        <span className="deck-group-title"><span className="deck-dot" /> 层数</span>
        <div className="stack">
          {stacks.length === 0 && <span className="tiny muted">当前构筑没有可叠层的增益。</span>}
          {stacks.map((s) => {
            const own = gates.filter((g) => g.sourceId === s.id);
            const lines = inputs?.stackGate ? gateLines(own, s.value, inputs.stackGate) : [];
            const counts = [...new Set(own.map((g) => g.count))].sort((a, b) => a - b);
            const hintId = `hint-stack-${s.id}`;
            return (
              <div className="field" key={s.id} data-state={lines.some((l) => l.tone === 'warn') ? 'warn' : undefined}>
                <span className="field-label">
                  <span>{s.label}</span>
                  <span className="field-value num">{`${s.value} / ${s.max}`}</span>
                </span>
                <Slider
                  label={s.label}
                  min={0}
                  max={s.max}
                  step={1}
                  value={s.value}
                  accentSlot={s.slot}
                  gates={counts}
                  valueText={counts.length > 0 ? `${s.value} / ${s.max}，门槛 ${counts.join('、')}` : undefined}
                  describedBy={lines.length > 0 ? hintId : undefined}
                  onChange={(v) => onStack(s.id, v, `stacks.${s.id}`)}
                />
                {lines.length > 0 && (
                  <span className="gate-lines" id={hintId} role="status" aria-live="polite">
                    {lines.map((l) => (
                      <span className="field-hint" key={`${l.tone}-${l.depId ?? l.text}`} data-tone={l.tone === 'warn' ? 'warn' : undefined} data-gate={l.tone}>
                        {l.text}
                      </span>
                    ))}
                  </span>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {inputs?.convert && (
        <ConvertGroup copy={inputs.convert} data={data} reports={converts} onOpen={onOpenConvert} />
      )}

      <div className="deck-group">
        <span className="deck-group-title"><span className="deck-dot" /> 敌方</span>
        <div className="stack">
          {inputs?.enemyTier && tiers && (
            <EnemyTierField copy={inputs.enemyTier} model={tiers} tier={input.enemy.tier} onTier={onEnemyTier} />
          )}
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
                  meta={[item.shared > 1 ? `${item.shared} 条记录共用此开关` : item.target, gateNotes.get(item.id)].filter(Boolean).join(' · ')}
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