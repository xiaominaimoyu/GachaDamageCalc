// Control-deck pieces for the new-algorithm inputs: enemy tier, the harmony pair and the
// read-only capped-convert group. All wording comes from `plugin.inputs`.

import { useEffect } from 'react';
import type { ConvertCopy, EnemyTierCopy, HarmonyInputSpec, UnverifiedSwitchesSpec } from '../engine';
import type { CalcInput, GameData } from '../schema/types';
import { Field, Icon, OptionalNumber, Select } from './controls';
import type { FieldState } from './controls';
import { INPUT_CONFIG } from './inputConfig';
import type { InputConfig } from './inputConfig';
import { fill, harmonyState, stepList, tierState } from './inputModel';
import type { ConvertReport, TierModel } from './inputModel';
import { fmtNum, fmtPct, statUnit } from './lib';

function ClearButton({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button type="button" className="btn btn-ghost btn-icon btn-sm field-clear" aria-label={label} onClick={onClick}>
      <Icon name="close" />
    </button>
  );
}

/* ---------- enemy tier ---------- */

export function EnemyTierField({
  copy,
  model,
  tier,
  config = INPUT_CONFIG,
  onTier,
}: {
  copy: EnemyTierCopy;
  model: TierModel;
  tier: number | undefined;
  config?: InputConfig;
  onTier: (tier: number | undefined) => void;
}) {
  const state = tierState(model, tier);
  const first = model.options[0];

  // Q1: off by default. When on, an empty tier takes the first row once, then stays editable.
  useEffect(() => {
    if (config.autoSelectTier && tier === undefined && first !== undefined) onTier(first);
  }, [config.autoSelectTier, tier, first, onTier]);

  const optionText = (n: number) =>
    config.showTierBase && copy.optionWithBase !== undefined && model.bases.has(n)
      ? fill(copy.optionWithBase, { n, value: fmtNum(model.bases.get(n) ?? 0, 2) })
      : fill(copy.optionLabel, { n });
  const options = [
    { value: '', label: copy.valueEmpty },
    ...model.options.map((n) => ({ value: String(n), label: optionText(n) })),
    ...(state.extraOption === undefined
      ? []
      : [{ value: String(state.extraOption), label: fill(copy.optionOutOfTable, { n: state.extraOption }) }]),
  ];

  let hint: string;
  let hintTone: 'bad' | undefined;
  if (state.status === 'empty') {
    hint = copy.errorMissing;
    hintTone = 'bad';
  } else if (state.status === 'ok') {
    hint = fill(copy.hintWhenOk, { stepList: stepList(model.steps.map((s) => s.index)), n: tier ?? '' });
  } else {
    hint = fill(copy.errorNotInTable, { stepList: stepList(state.failing), n: tier ?? '' });
    hintTone = 'bad';
  }
  const fieldState: FieldState = state.status === 'error' ? 'error' : state.status === 'ok' ? 'ok' : 'empty';

  return (
    <Field
      label={copy.label}
      htmlFor="field-enemy-tier"
      state={fieldState}
      hint={hint}
      hintId="hint-enemy-tier"
      hintTone={hintTone}
      action={tier === undefined ? undefined : <ClearButton label={copy.clear} onClick={() => onTier(undefined)} />}
    >
      <Select
        id="field-enemy-tier"
        label={copy.label}
        value={tier === undefined ? '' : String(tier)}
        options={options}
        invalid={state.status === 'error'}
        describedBy="hint-enemy-tier help-enemy-tier"
        onChange={(v) => onTier(v === '' ? undefined : Number(v))}
      />
      <span className="field-hint" id="help-enemy-tier">{copy.help}</span>
      <span className="field-hint">{copy.groupNote}</span>
    </Field>
  );
}

/* ---------- harmony pair ---------- */

export function HarmonyGroup({
  spec,
  policies,
  config = INPUT_CONFIG,
  onValue,
}: {
  spec: HarmonyInputSpec;
  policies: CalcInput['policies'];
  config?: InputConfig;
  /** `undefined` removes the policy key. */
  onValue: (key: string, value: number | undefined) => void;
}) {
  const c = spec.copy;
  const st = harmonyState(spec, policies, config);
  const ampRange = config.ampButtonRange;
  const respRange = config.respondersButtonRange;
  const fieldState = (has: boolean, warn: string | undefined): FieldState => (warn ? 'warn' : has ? 'ok' : 'empty');

  let preview;
  if (st.kind === 'ok' && st.preview) {
    preview = (
      <p className="notice" data-tone="info">
        <Icon name="info" />
        <span>
          {fill(c.previewOk, {
            pct: fmtPct(st.preview.bonus, 3),
            ampUsed: fmtNum(st.preview.ampUsed, 4),
            layers: st.preview.layers,
          })}
        </span>
      </p>
    );
  } else if (st.kind === 'partial') {
    preview = (
      <p className="notice" data-tone="warn">
        <Icon name="warn" />
        <span>{fill(c.previewPartial, { missing: st.missing === 'amp' ? c.ampLabel : c.respondersLabel })}</span>
      </p>
    );
  } else {
    preview = <p className="field-hint">{c.previewEmpty}</p>;
  }

  return (
    <div className="deck-group" id="deck-harmony">
      <span className="deck-group-title"><span className="deck-dot" /> {c.groupTitle}</span>
      <div className="stack">
        <Field
          label={c.ampLabel}
          htmlFor="field-harmony-amp"
          value={st.amp === undefined ? undefined : fill(c.ampValueUnit, { n: fmtNum(st.amp, 4) })}
          state={fieldState(st.amp !== undefined, st.ampWarn)}
          hint={st.ampWarn ?? c.ampHelp}
          hintId="hint-harmony-amp"
          hintTone={st.ampWarn ? 'warn' : undefined}
          action={
            st.amp === undefined ? undefined : <ClearButton label={c.clearAmp} onClick={() => onValue(spec.ampKey, undefined)} />
          }
        >
          <OptionalNumber
            id="field-harmony-amp"
            label={c.ampLabel}
            value={st.amp}
            min={ampRange.min}
            max={ampRange.max}
            step={config.ampStep}
            placeholder={c.placeholder}
            describedBy="hint-harmony-amp harmony-preview"
            warn={st.ampWarn !== undefined}
            invalidText={c.invalidNumber}
            onChange={(v) => onValue(spec.ampKey, v)}
          />
        </Field>
        <Field
          label={c.respondersLabel}
          htmlFor="field-harmony-responders"
          value={
            st.responders === undefined
              ? undefined
              : fill(c.respondersValueUnit, {
                  n: fmtNum(st.responders, 4),
                  layers: 1 + Math.max(0, Math.floor(st.responders)),
                })
          }
          state={fieldState(st.responders !== undefined, st.respondersWarn)}
          hint={st.respondersWarn ?? c.respondersHelp}
          hintId="hint-harmony-responders"
          hintTone={st.respondersWarn ? 'warn' : undefined}
          action={
            st.responders === undefined ? undefined : (
              <ClearButton label={c.clearResponders} onClick={() => onValue(spec.respondersKey, undefined)} />
            )
          }
        >
          <OptionalNumber
            id="field-harmony-responders"
            label={c.respondersLabel}
            value={st.responders}
            min={respRange.min}
            max={respRange.max}
            step={1}
            placeholder={c.placeholder}
            describedBy="hint-harmony-responders harmony-preview"
            warn={st.respondersWarn !== undefined}
            invalidText={c.invalidNumber}
            onChange={(v) => onValue(spec.respondersKey, v)}
          />
        </Field>
        <div id="harmony-preview" role="status" aria-live="polite">{preview}</div>
      </div>
    </div>
  );
}

/* ---------- capped convert (read-only) ---------- */

/** A value printed in the unit of the stat key it belongs to. */
export function fmtByKey(data: GameData, key: string, value: number, flatKeys: readonly string[] = []): string {
  const flat = flatKeys.includes(key) || statUnit(data, key) === 'flat';
  return flat ? fmtNum(value, 1) : fmtPct(value);
}

export function fmtTargetValue(data: GameData, target: string, value: number): string {
  const key = target.startsWith('stat.') ? target.slice('stat.'.length) : target;
  return fmtByKey(data, key, value);
}

export function convertChip(copy: ConvertCopy, report: ConvertReport): { text: string; tone?: 'info' | 'warn' } | undefined {
  if (report.state === 'inactive') return { text: copy.chipInactive, tone: 'warn' };
  if (report.ambiguousPanel) return { text: copy.chipDuplicate, tone: 'info' };
  const kind = report.status?.kind;
  if (kind === 'capped') return { text: copy.chipCapped, tone: 'info' };
  if (kind === 'open') return { text: copy.chipOpen };
  if (kind === 'zero') return { text: copy.chipZero };
  if (kind === 'unknown') return { text: copy.chipUnknown, tone: 'warn' };
  return undefined;
}

export function convertValues(data: GameData, copy: ConvertCopy, report: ConvertReport) {
  const { spec, target } = report;
  const st = report.status;
  const statText = (n: number) => fmtByKey(data, spec.stat, n, copy.flatStats);
  const out = {
    statLabel: copy.statLabels[spec.stat] ?? spec.stat,
    per: statText(spec.per),
    gain: fmtTargetValue(data, target, spec.gain),
    cap: fmtTargetValue(data, target, spec.cap),
    source: st ? statText(st.source) : '—',
    steps: st ? fmtNum(st.steps, 0) : '—',
    value: st ? fmtTargetValue(data, target, st.value) : '—',
    raw: st ? fmtTargetValue(data, target, st.raw) : '—',
  };
  return out;
}

export function ConvertGroup({
  copy,
  data,
  reports,
  onOpen,
}: {
  copy: ConvertCopy;
  data: GameData;
  reports: ConvertReport[];
  onOpen: (zoneKey: string, modifierId: string) => void;
}) {
  if (reports.length === 0) return null;
  return (
    <div className="deck-group" id="deck-convert" aria-describedby="convert-help">
      <span className="deck-group-title"><span className="deck-dot" /> {copy.groupTitle}</span>
      <p className="tiny muted" id="convert-help">{copy.help}</p>
      <ul className="convert-list">
        {reports.map((r) => {
          const v = convertValues(data, copy, r);
          const chip = convertChip(copy, r);
          const st = r.status;
          const fill100 = st && r.spec.cap > 0 ? Math.min(1, Math.max(0, st.raw / r.spec.cap)) * 100 : 0;
          const meterText = fill(copy.meter, { label: r.label, value: v.value, cap: v.cap });
          return (
            <li className="convert-row" key={r.modifierId} data-kind={r.ambiguousPanel ? 'ambiguous' : r.state === 'active' ? st?.kind : r.state}>
              <span className="convert-head">
                <button
                  type="button"
                  className="convert-open"
                  disabled={r.zoneKey === undefined}
                  onClick={() => r.zoneKey !== undefined && onOpen(r.zoneKey, r.modifierId)}
                >
                  {r.label}
                </button>
                {chip && (
                  <span className="chip" data-tone={chip.tone}>
                    {chip.text}
                  </span>
                )}
              </span>
              {st && (
                <>
                  <span className="convert-value num">{v.value} / {v.cap}</span>
                  <svg className="convert-meter" role="img" aria-label={meterText}>
                    <rect className="convert-meter-rail" x="0" y="0" width="100%" height="8" />
                    <rect className="convert-meter-fill" x="0" y="0" width={`${fill100}%`} height="8" />
                  </svg>
                  <span className="tiny muted">
                    {r.ambiguousPanel
                      ? copy.helpDuplicate
                      : fill(copy.formula, {
                          statLabel: v.statLabel,
                          source: v.source,
                          per: v.per,
                          gain: v.gain,
                          cap: v.cap,
                          steps: v.steps,
                          value: v.value,
                        })}
                  </span>
                </>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/* ---------- unverified enum policies ---------- */

export function UnverifiedSwitchesGroup({
  spec,
  policies,
  onPolicy,
}: {
  spec: UnverifiedSwitchesSpec;
  policies: CalcInput['policies'];
  onPolicy: (key: string, value: string) => void;
}) {
  const noteId = 'unverified-switches-note';
  return (
    <div className="deck-group" data-group="unverified-switches">
      <span className="deck-group-title">
        <span className="deck-dot" /> {spec.groupTitle}
      </span>
      <p className="field-hint" id={noteId}>
        {spec.groupNote}
      </p>
      <div className="stack">
        {spec.items.map((item, i) => {
          const id = `field-unverified-switch-${i}`;
          const hintId = `${id}-hint`;
          const value = String(policies?.[item.key] ?? item.defaultValue);
          return (
            <Field
              key={id}
              label={item.label}
              htmlFor={id}
              hint={spec.help}
              hintId={hintId}
              badge={
                <span className="badge" aria-label={spec.badgeAria}>
                  {spec.badge}
                </span>
              }
            >
              <Select
                id={id}
                label={item.label}
                value={value}
                options={item.options}
                describedBy={`${noteId} ${hintId}`}
                onChange={(v) => onPolicy(item.key, v)}
              />
            </Field>
          );
        })}
      </div>
    </div>
  );
}

