// Conditional policy panels (string switches) for the control deck.
// All wording comes from the plugin; this file holds no game-specific text.
// The shown value is the stored value only when it is an allowed string, otherwise
// the switch's own default. The first option is never treated as the default.

import { useState } from 'react';
import type { PolicyPanelSpec, PolicyPanelSwitch } from '../engine/types';
import type { CalcInput, GameData } from '../schema/types';
import { Select } from './controls';

export function visiblePolicyPanels(
  panels: readonly PolicyPanelSpec[] | undefined,
  input: CalcInput,
  data: GameData,
): PolicyPanelSpec[] {
  return (panels ?? []).filter((p) => p.visible(input, data));
}

export interface PolicySwitchState {
  /** Value the calculation uses. */
  effective: string;
  invalid: boolean;
  changed: boolean;
  stored: boolean;
}

export function policySwitchState(sw: PolicyPanelSwitch, policies: CalcInput['policies']): PolicySwitchState {
  const stored = policies !== undefined && Object.hasOwn(policies, sw.key);
  const raw = stored ? policies[sw.key] : undefined;
  if (!stored) return { effective: sw.default, invalid: false, changed: false, stored };
  if (typeof raw === 'string' && sw.options.includes(raw)) {
    return { effective: raw, invalid: false, changed: raw !== sw.default, stored };
  }
  return { effective: sw.default, invalid: true, changed: true, stored };
}

const fillText = (tpl: string, vars: Record<string, string | number>) =>
  tpl.replace(/\{(\w+)\}/g, (m, k: string) => (k in vars ? String(vars[k]) : m));

/** Disclosure button: works with click, touch tap and keyboard (Enter / Space). */
function HintDisclosure({ id, label, name, text, detail }: { id: string; label: string; name: string; text: string; detail?: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        className="chip policy-hint-btn"
        data-tone="warn"
        aria-expanded={open}
        aria-controls={id}
        aria-label={`${name}：${label}`}
        onClick={() => setOpen((v) => !v)}
      >
        {label}
      </button>
      <p className="field-hint policy-hint" id={id} data-tone="warn" hidden={!open}>
        {text}
        {detail !== undefined && <> {detail}</>}
      </p>
    </>
  );
}

export function PolicyPanel({
  spec,
  policies,
  onChange,
  onClear,
}: {
  spec: PolicyPanelSpec;
  policies: CalcInput['policies'];
  onChange: (key: string, value: string) => void;
  /** Removes the given keys from the policies (back to the code defaults). */
  onClear: (keys: readonly string[]) => void;
}) {
  const copy = spec.copy;
  const byKey = new Map(spec.switches.map((s) => [s.key, s]));
  const states = new Map(spec.switches.map((s) => [s.key, policySwitchState(s, policies)]));
  const changedCount = [...states.values()].filter((s) => s.changed).length;
  const anyStored = [...states.values()].some((s) => s.stored);
  const titleId = `policy-panel-${spec.id}-title`;

  const optionLabel = (sw: PolicyPanelSwitch, value: string) =>
    `${sw.optionLabels[value] ?? value}${value === sw.default ? copy.defaultSuffix : ''}`;

  const renderSwitch = (sw: PolicyPanelSwitch) => {
    const st = states.get(sw.key)!;
    const selectId = `policy-panel-${spec.id}-${sw.key}`;
    const hintId = `${selectId}-hint`;
    const evidenceId = `${selectId}-evidence`;
    const invalidId = `${selectId}-invalid`;
    const describedBy = [evidenceId, hintId, st.invalid ? invalidId : undefined].filter(Boolean).join(' ');
    return (
      <div
        className="policy-switch"
        key={sw.key}
        data-key={sw.key}
        data-changed={st.changed ? 'true' : undefined}
        data-invalid={st.invalid ? 'true' : undefined}
      >
        <div className="policy-switch-head">
          <label className="field-label" htmlFor={selectId}>
            <span>{sw.label}</span>
          </label>
          <HintDisclosure id={hintId} label={copy.unverified} name={sw.label} text={sw.hint} detail={sw.detail} />
          {st.changed ? (
            <span className="chip" data-tone="info">{copy.statusChanged}</span>
          ) : (
            <span className="chip">{copy.statusDefault}</span>
          )}
        </div>
        <Select
          id={selectId}
          label={sw.label}
          value={st.effective}
          options={sw.options.map((v) => ({ value: v, label: optionLabel(sw, v) }))}
          describedBy={describedBy}
          invalid={st.invalid}
          onChange={(v) => {
            if (sw.options.includes(v)) onChange(sw.key, v);
          }}
        />
        <span className="field-hint" id={evidenceId}>{sw.evidence}</span>
        {st.invalid && (
          <span className="field-hint" id={invalidId} data-tone="warn" role="status">
            {fillText(copy.invalid, { label: sw.label, defaultLabel: sw.optionLabels[sw.default] ?? sw.default })}
          </span>
        )}
        {st.stored && (
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            aria-label={`${copy.resetOne}：${sw.label}`}
            onClick={() => onClear([sw.key])}
          >
            {copy.resetOne}
          </button>
        )}
      </div>
    );
  };

  return (
    <div className="deck-group policy-panel" data-panel={spec.id} role="group" aria-labelledby={titleId}>
      <span className="deck-group-title" id={titleId}>
        <span className="deck-dot" /> {spec.title}
        <span className="chip" data-tone="warn">{spec.badge}</span>
      </span>
      <div className="stack">
        <p className="tiny muted">{spec.intro}</p>
        <p className="field-hint" data-tone="warn">{spec.defaultNote}</p>
        {spec.dataNote !== undefined && <p className="tiny muted">{spec.dataNote}</p>}
        <p className="tiny" role="status" data-policy-summary="">
          {changedCount === 0 ? copy.summaryDefault : fillText(copy.summaryChanged, { count: changedCount })}
        </p>

        {spec.sections.map((section) => (
          <div className="deck-subgroup policy-section" key={section.title}>
            <span className="deck-subtitle"><span className="deck-dot" /> {section.title}</span>
            <span className="tiny muted">{section.note}</span>
            {section.keys
              .map((k) => byKey.get(k))
              .filter((s): s is PolicyPanelSwitch => s !== undefined)
              .map(renderSwitch)}
          </div>
        ))}

        <div className="row row-wrap">
          <button
            type="button"
            className="btn btn-sm"
            disabled={!anyStored}
            onClick={() => onClear(spec.switches.map((s) => s.key))}
          >
            {copy.resetAll}
          </button>
          <span className="tiny muted">{copy.resetNote}</span>
        </div>
      </div>
    </div>
  );
}
