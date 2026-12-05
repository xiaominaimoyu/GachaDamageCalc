// Control primitives. Every dynamic visual is a class, a data attribute or an SVG
// geometry attribute: the CSP is style-src 'self', so inline styles are never used.

import { useState } from 'react';
import type { ReactNode } from 'react';
import { parseTyped } from './inputModel';
import { clamp } from './lib';

export type IconName =
  | 'grip' | 'plus' | 'trash' | 'copy' | 'up' | 'down' | 'search' | 'undo' | 'redo'
  | 'download' | 'upload' | 'reset' | 'dice' | 'close' | 'chevron' | 'info' | 'warn'
  | 'check' | 'bolt' | 'target' | 'layers' | 'save' | 'sort' | 'flask' | 'spark';

const PATHS: Record<IconName, ReactNode> = {
  grip: <><circle cx="7" cy="6" r="1.4" /><circle cx="13" cy="6" r="1.4" /><circle cx="7" cy="12" r="1.4" /><circle cx="13" cy="12" r="1.4" /><circle cx="7" cy="18" r="1.4" /><circle cx="13" cy="18" r="1.4" /></>,
  plus: <path d="M10 4v12M4 10h12" />,
  trash: <path d="M4 6h12M8 6V4h4v2M6 6l1 11h6l1-11M9 9v5M11 9v5" />,
  copy: <><rect x="7" y="7" width="9" height="9" /><path d="M4 13V4h9" /></>,
  up: <path d="M10 15V5M5 10l5-5 5 5" />,
  down: <path d="M10 5v10M5 10l5 5 5-5" />,
  search: <><circle cx="9" cy="9" r="5" /><path d="M13 13l4 4" /></>,
  undo: <path d="M7 9H4V6M4.5 9a6 6 0 1 1 1.6 6" />,
  redo: <path d="M13 9h3V6M15.5 9a6 6 0 1 0-1.6 6" />,
  download: <path d="M10 4v9M6 9l4 4 4-4M4 16h12" />,
  upload: <path d="M10 13V4M6 8l4-4 4 4M4 16h12" />,
  reset: <path d="M15 9A6 6 0 1 0 16 12M15 4v5h-5" />,
  dice: <><rect x="4" y="4" width="12" height="12" rx="2" /><circle cx="8" cy="8" r="1.1" /><circle cx="12" cy="12" r="1.1" /><circle cx="12" cy="8" r="1.1" /><circle cx="8" cy="12" r="1.1" /></>,
  close: <path d="M5 5l10 10M15 5L5 15" />,
  chevron: <path d="M7 4l6 6-6 6" />,
  info: <><circle cx="10" cy="10" r="7" /><path d="M10 9v5M10 6.4v.6" /></>,
  warn: <><path d="M10 3l7 13H3z" /><path d="M10 8v4M10 14v.6" /></>,
  check: <path d="M4 10l4 4 8-8" />,
  bolt: <path d="M11 3L5 11h4l-1 6 6-8h-4z" />,
  target: <><circle cx="10" cy="10" r="6.5" /><circle cx="10" cy="10" r="2.5" /><path d="M10 1v3M10 16v3M1 10h3M16 10h3" /></>,
  layers: <path d="M10 3l7 4-7 4-7-4zM3 11l7 4 7-4M3 14.5l7 4 7-4" />,
  save: <path d="M4 4h9l3 3v9H4zM7 4v5h6V4M7 16v-4h6v4" />,
  sort: <path d="M5 6h10M5 10h7M5 14h4" />,
  flask: <path d="M8 3v5L4 15a1.6 1.6 0 0 0 1.4 2h9.2A1.6 1.6 0 0 0 16 15l-4-7V3M7 3h6M6.5 12h7" />,
  spark: <path d="M10 2l1.8 5.4L17 9l-5.2 1.6L10 16l-1.8-5.4L3 9l5.2-1.6z" />,
};

export function Icon({ name, className }: { name: IconName; className?: string }) {
  const filled = name === 'grip' || name === 'dice';
  return (
    <svg
      className={className}
      viewBox="0 0 20 20"
      width="20"
      height="20"
      aria-hidden="true"
      focusable="false"
      fill={filled ? 'currentColor' : 'none'}
      stroke={filled ? 'none' : 'currentColor'}
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {PATHS[name]}
    </svg>
  );
}

export type FieldState = 'empty' | 'ok' | 'warn' | 'error';

export function Field({
  label,
  value,
  hint,
  htmlFor,
  state,
  hintId,
  hintTone,
  badge,
  action,
  children,
}: {
  label: string;
  value?: string;
  hint?: string;
  /** Id of the control: the label becomes a real <label for>. */
  htmlFor?: string;
  state?: FieldState;
  hintId?: string;
  hintTone?: 'warn' | 'bad';
  /** A short mark after the label, e.g. an unverified badge. Wording comes from the caller. */
  badge?: ReactNode;
  /** Small control on the label row, e.g. a clear button. */
  action?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="field" data-state={state}>
      <span className="field-label">
        <span className="field-label-main">
          {htmlFor === undefined ? <span>{label}</span> : <label htmlFor={htmlFor}>{label}</label>}
          {badge}
        </span>
        {value !== undefined && <span className="field-value num">{value}</span>}
        {action}
      </span>
      {children}
      {hint !== undefined && (
        <span className="field-hint" id={hintId} data-tone={hintTone}>
          {hint}
        </span>
      )}
    </div>
  );
}

export function Slider({
  label,
  min,
  max,
  step,
  value,
  onChange,
  format,
  disabled,
  accentSlot,
  gates,
  valueText,
  describedBy,
}: {
  label: string;
  min: number;
  max: number;
  step: number;
  value: number;
  onChange: (v: number) => void;
  format?: (v: number) => string;
  disabled?: boolean;
  accentSlot?: number;
  /** Threshold marks on the rail (stack-count gates). Decoration only; the text carries the meaning. */
  gates?: number[];
  /** Replaces the spoken value text. */
  valueText?: string;
  describedBy?: string;
}) {
  const span = max - min;
  const pct = span === 0 ? 0 : clamp(((value - min) / span) * 100, 0, 100);
  const text = valueText ?? (format ? format(value) : String(value));
  return (
    <span className="slider" data-disabled={disabled === true} data-slot={accentSlot}>
      <svg className="slider-svg" aria-hidden="true">
        <rect className="slider-rail" x="0" y="10" width="100%" height="4" rx="2" />
        <rect className="slider-fill" x="0" y="10" width={`${pct}%`} height="4" rx="2" />
        {(gates ?? []).map((g) => (
          <rect
            key={g}
            className="slider-gate"
            x={`${span === 0 ? 0 : clamp(((g - min) / span) * 100, 0, 100)}%`}
            y="5"
            width="2"
            height="14"
          />
        ))}
        <circle className="slider-thumb" cx={`${pct}%`} cy="12" r="6" />
      </svg>
      <input
        className="slider-input"
        type="range"
        name={label}
        min={min}
        max={max}
        step={step}
        value={value}
        disabled={disabled}
        aria-label={label}
        aria-valuetext={text}
        aria-describedby={describedBy}
        onChange={(e) => onChange(Number(e.target.value))}
      />
    </span>
  );
}

export function Stepper({
  label,
  min,
  max,
  step = 1,
  value,
  onChange,
  disabled,
}: {
  label: string;
  min: number;
  max: number;
  step?: number;
  value: number;
  onChange: (v: number) => void;
  disabled?: boolean;
}) {
  const set = (v: number) => onChange(clamp(Math.round(v / step) * step, min, max));
  return (
    <span className="stepper">
      <button
        type="button"
        className="stepper-btn"
        aria-label={`减少${label}`}
        disabled={disabled === true || value <= min}
        onClick={() => set(value - step)}
      >
        −
      </button>
      <input
        className="stepper-input"
        type="number"
        name={label}
        min={min}
        max={max}
        step={step}
        value={value}
        disabled={disabled}
        aria-label={label}
        onChange={(e) => {
          const n = Number(e.target.value);
          if (Number.isFinite(n)) set(n);
        }}
      />
      <button
        type="button"
        className="stepper-btn"
        aria-label={`增加${label}`}
        disabled={disabled === true || value >= max}
        onClick={() => set(value + step)}
      >
        +
      </button>
    </span>
  );
}

/**
 * A number that may be absent. Empty is "no value" (the caller removes the key), never 0.
 * Valid numbers are written as they are typed; empty is written on blur or by the clear
 * button; anything that is not a finite number is not written and the box shows an error.
 * The +/- buttons only move the value inside [min, max]: a stored value outside that range
 * is shown and kept, and only disables the button that would push further out.
 */
export function OptionalNumber({
  id,
  label,
  value,
  min,
  max,
  step = 1,
  placeholder,
  describedBy,
  warn,
  invalidText,
  onChange,
}: {
  id: string;
  label: string;
  value: number | undefined;
  min: number;
  max: number;
  step?: number;
  placeholder?: string;
  describedBy?: string;
  warn?: boolean;
  /** Shown under the box while it holds text that is not a finite number. */
  invalidText: string;
  onChange: (v: number | undefined) => void;
}) {
  const show = (v: number | undefined) => (v === undefined ? '' : String(v));
  const [draft, setDraft] = useState(show(value));
  const [seen, setSeen] = useState(value);
  const [bad, setBad] = useState(false);
  // Adopt a value that changed from outside (undo, import, clear) without an effect.
  if (seen !== value) {
    setSeen(value);
    setDraft(show(value));
    if (bad) setBad(false);
  }
  const move = (dir: 1 | -1) => {
    const from = value ?? 0;
    const next = value === undefined ? 0 : clamp(from + dir * step, Math.min(min, from), Math.max(max, from));
    onChange(next);
  };
  const state: FieldState | undefined = bad ? 'error' : warn === true ? 'warn' : undefined;
  const invalidId = `${id}-invalid`;
  return (
    <>
      <span className="stepper" data-state={state}>
        <button
          type="button"
          className="stepper-btn"
          aria-label={`减少${label}`}
          disabled={value !== undefined && value <= min}
          onClick={() => move(-1)}
        >
          −
        </button>
        <input
          id={id}
          className="stepper-input"
          type="text"
          inputMode="decimal"
          autoComplete="off"
          name={label}
          value={draft}
          placeholder={placeholder}
          aria-label={label}
          aria-invalid={bad ? true : undefined}
          aria-describedby={bad ? `${invalidId} ${describedBy ?? ''}`.trim() : describedBy}
          onChange={(e) => {
            const text = e.target.value;
            setDraft(text);
            const parsed = parseTyped(text);
            setBad(parsed.kind === 'invalid');
            if (parsed.kind === 'number') onChange(parsed.value);
          }}
          onBlur={() => {
            if (parseTyped(draft).kind === 'empty' && value !== undefined) onChange(undefined);
          }}
          onKeyDown={(e) => {
            if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
              e.preventDefault();
              move(e.key === 'ArrowUp' ? 1 : -1);
            }
          }}
        />
        <button
          type="button"
          className="stepper-btn"
          aria-label={`增加${label}`}
          disabled={value !== undefined && value >= max}
          onClick={() => move(1)}
        >
          +
        </button>
      </span>
      {bad && (
        <span className="field-hint" id={invalidId} data-tone="bad" role="status">
          {invalidText}
        </span>
      )}
    </>
  );
}

export function Switch({
  label,
  meta,
  checked,
  onChange,
  disabled,
}: {
  label: string;
  meta?: string;
  checked: boolean;
  onChange: (v: boolean) => void;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      role="switch"
      className="switch"
      aria-checked={checked}
      disabled={disabled}
      onClick={() => onChange(!checked)}
    >
      <span className="switch-track" aria-hidden="true">
        <span className="switch-knob" />
      </span>
      <span className="switch-body">
        <span className="switch-label">{label}</span>
        {meta !== undefined && <span className="switch-meta">{meta}</span>}
      </span>
    </button>
  );
}

export function Segmented<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: { value: T; label: string }[];
  onChange: (v: T) => void;
}) {
  return (
    <div className="segmented" role="radiogroup" aria-label={label}>
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          className="segment"
          aria-checked={value === o.value}
          onClick={() => onChange(o.value)}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function Select({
  label,
  value,
  options,
  onChange,
  disabled,
  id,
  invalid,
  describedBy,
}: {
  label: string;
  value: string;
  options: { value: string; label: string }[];
  onChange: (v: string) => void;
  disabled?: boolean;
  id?: string;
  invalid?: boolean;
  describedBy?: string;
}) {
  return (
    <select
      id={id}
      className="select"
      name={label}
      aria-label={label}
      aria-invalid={invalid === true ? true : undefined}
      aria-describedby={describedBy}
      data-state={invalid === true ? 'error' : undefined}
      value={value}
      disabled={disabled}
      onChange={(e) => onChange(e.target.value)}
    >
      {options.map((o) => (
        <option key={o.value} value={o.value}>
          {o.label}
        </option>
      ))}
    </select>
  );
}

export function Notice({ tone, children }: { tone?: 'warn' | 'bad' | 'info'; children: ReactNode }) {
  return (
    <p className="notice" data-tone={tone ?? 'warn'} role={tone === 'bad' ? 'alert' : 'note'}>
      <Icon name={tone === 'bad' ? 'warn' : 'info'} />
      <span>{children}</span>
    </p>
  );
}