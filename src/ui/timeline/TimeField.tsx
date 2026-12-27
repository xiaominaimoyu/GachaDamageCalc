// Accessible integer-millisecond time input with unit-aware string parsing,
// conversion hint, optional clear button, and local-invalid tracking.

import { useEffect, useState } from 'react';
import type { Ms } from '../../schema/timeline';
import {
  formatTimeAlt,
  formatTimeValue,
  parseTimeInput,
  type TimelineUnit,
} from './model';

export interface TimeFieldProps {
  id: string;
  label: string;
  ownerLabel: string;
  value: Ms | undefined;
  unit: TimelineUnit;
  required?: boolean;
  readOnly?: boolean;
  help?: string;
  extraError?: string;
  validateMs?: (ms: Ms) => string | undefined;
  onCommit: (ms: Ms | undefined) => void;
  onInvalidChange: (fieldId: string, error: string | undefined) => void;
  clearable?: boolean;
}

export function TimeField({
  id,
  label,
  ownerLabel,
  value,
  unit,
  required = false,
  readOnly = false,
  help,
  extraError,
  validateMs,
  onCommit,
  onInvalidChange,
  clearable = false,
}: TimeFieldProps) {
  const syncKey = `${value ?? ''}|${unit}`;
  const [prevSyncKey, setPrevSyncKey] = useState(syncKey);
  const [text, setText] = useState(() => (value === undefined ? '' : formatTimeValue(value, unit)));
  const [localError, setLocalError] = useState<string | undefined>(undefined);

  if (syncKey !== prevSyncKey) {
    setPrevSyncKey(syncKey);
    setText(value === undefined ? '' : formatTimeValue(value, unit));
    setLocalError(undefined);
  }

  useEffect(() => {
    onInvalidChange(id, undefined);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [syncKey]);

  useEffect(() => {
    return () => {
      onInvalidChange(id, undefined);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  const commit = (raw: string) => {
    if (readOnly) return;
    const trimmed = raw.trim();
    if (trimmed === '') {
      if (required) {
        const msg = `请填写${label}。`;
        setLocalError(msg);
        onInvalidChange(id, msg);
        return;
      }
      setLocalError(undefined);
      onInvalidChange(id, undefined);
      onCommit(undefined);
      return;
    }
    const parsed = parseTimeInput(raw, unit);
    if (!parsed.ok) {
      setLocalError(parsed.message);
      onInvalidChange(id, parsed.message);
      return;
    }
    if (validateMs) {
      const customErr = validateMs(parsed.ms);
      if (customErr) {
        setLocalError(customErr);
        onInvalidChange(id, customErr);
        return;
      }
    }
    setLocalError(undefined);
    onInvalidChange(id, undefined);
    setText(formatTimeValue(parsed.ms, unit));
    onCommit(parsed.ms);
  };

  const shownError = localError ?? extraError;
  const unitId = `${id}-unit`;
  const convertId = `${id}-convert`;
  const helpId = `${id}-help`;
  const errorId = `${id}-error`;

  const describedBy = [
    unitId,
    value !== undefined && !localError ? convertId : undefined,
    help ? helpId : undefined,
    shownError ? errorId : undefined,
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <div className="tl-field">
      <label htmlFor={id} className="tl-label">
        {label}
        {required && <span aria-hidden="true"> *</span>}
      </label>
      <div className="tl-input-row">
        <input
          id={id}
          type="text"
          className="tl-input num"
          inputMode={unit === 's' ? 'decimal' : 'numeric'}
          value={text}
          readOnly={readOnly}
          aria-required={required || undefined}
          aria-invalid={shownError ? 'true' : undefined}
          aria-describedby={describedBy || undefined}
          onChange={(e) => setText(e.target.value)}
          onBlur={(e) => commit(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              commit(text);
            }
          }}
        />
        <span id={unitId} className="tl-unit-tag">
          {unit === 'ms' ? '毫秒' : '秒'}
        </span>
        {clearable && !readOnly && value !== undefined && (
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            aria-label={`清除${ownerLabel}的${label}`}
            onClick={() => {
              setText('');
              setLocalError(undefined);
              onInvalidChange(id, undefined);
              onCommit(undefined);
            }}
          >
            清除
          </button>
        )}
      </div>
      {value !== undefined && !localError && (
        <span id={convertId} className="tl-convert">
          {formatTimeAlt(value, unit)}
        </span>
      )}
      {help && (
        <p id={helpId} className="tl-help">
          {help}
        </p>
      )}
      {shownError && (
        <p id={errorId} className="tl-error">
          错误：{shownError}
        </p>
      )}
    </div>
  );
}
