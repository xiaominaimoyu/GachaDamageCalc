// Invalid reference indicator and repair controls for the four invalid-ref
// markers (deletedStep, deletedAction, deletedHit, deletedEffectTrack).
// Displays non-color-only badge (icon + text + dashed border), formerId as
// plain text, "重新选择" (with Escape cancel returning focus), and "删除此条目".

import { useRef, useState } from 'react';

export interface InvalidRefOption {
  value: string;
  label: string;
}

export function InvalidRefRepair({
  id,
  ownerLabel,
  fieldLabel,
  formerId,
  reason,
  options,
  disabled,
  extraRemoveLabel,
  onReselect,
  onDeleteOwner,
  onExtraRemove,
  onAnnounce,
}: {
  id: string;
  ownerLabel: string;
  fieldLabel: string;
  formerId: string;
  reason: string;
  options: InvalidRefOption[];
  disabled?: boolean;
  extraRemoveLabel?: string;
  onReselect: (value: string) => void;
  onDeleteOwner: () => void;
  onExtraRemove?: () => void;
  onAnnounce: (msg: string) => void;
}) {
  const [picking, setPicking] = useState(false);
  const [tipOpen, setTipOpen] = useState(false);
  const reselectBtnRef = useRef<HTMLButtonElement>(null);
  const selectRef = useRef<HTMLSelectElement>(null);
  const descId = `${id}-invalid-desc`;

  const openPicker = () => {
    setPicking(true);
    window.requestAnimationFrame(() => {
      selectRef.current?.focus();
    });
  };

  const cancelPicker = () => {
    setPicking(false);
    window.requestAnimationFrame(() => {
      reselectBtnRef.current?.focus();
    });
  };

  return (
    <div className="tl-invalid-box" id={id}>
      <div className="tl-invalid-head">
        <button
          type="button"
          className="chip tl-invalid-badge"
          data-tone="bad"
          aria-label={`${ownerLabel} · ${fieldLabel} · 引用已失效，查看说明`}
          aria-expanded={tipOpen}
          aria-describedby={descId}
          onClick={() => setTipOpen((v) => !v)}
          onKeyDown={(e) => {
            if (e.key === 'Escape') setTipOpen(false);
          }}
        >
          <span aria-hidden="true">⚠</span> 引用已失效
        </button>
        <span id={descId} className="tl-error">
          {ownerLabel} · {fieldLabel}：{reason}（原编号：{formerId}）
        </span>
      </div>

      {tipOpen && (
        <p className="tl-help">
          原引用目标已不存在（原编号：{formerId}）。请点击「重新选择」绑定到有效条目，或删除此条目。
        </p>
      )}

      {picking ? (
        <div className="tl-reselect-row">
          <label htmlFor={`${id}-picker`} className="tl-label">
            重新选择 {fieldLabel}
          </label>
          <select
            ref={selectRef}
            id={`${id}-picker`}
            className="tl-select"
            aria-invalid="true"
            aria-describedby={descId}
            defaultValue=""
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                e.preventDefault();
                cancelPicker();
              }
            }}
            onChange={(e) => {
              if (!e.target.value) return;
              const card = e.currentTarget.closest('.tl-item-card') as HTMLElement | null;
              onReselect(e.target.value);
              setPicking(false);
              onAnnounce(`已重新选择 ${ownerLabel} 的${fieldLabel}。`);
              window.requestAnimationFrame(() => {
                const restored = document.getElementById(id);
                if (
                  restored &&
                  ['INPUT', 'SELECT', 'BUTTON', 'TEXTAREA'].includes(restored.tagName)
                ) {
                  restored.focus();
                  return;
                }
                const fallback =
                  card?.querySelector<HTMLElement>('button, select, input') ??
                  document.getElementById('timeline')?.querySelector<HTMLElement>('button');
                fallback?.focus();
              });
            }}
          >
            <option value="">请选择新目标…</option>
            {options.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
          <button type="button" className="btn btn-ghost btn-sm" onClick={cancelPicker}>
            取消选择
          </button>
        </div>
      ) : (
        <div className="tl-invalid-actions">
          <button
            ref={reselectBtnRef}
            type="button"
            className="btn btn-sm"
            disabled={disabled || options.length === 0}
            aria-label={`重新选择 ${ownerLabel} 的${fieldLabel}`}
            onClick={openPicker}
          >
            重新选择
          </button>
          {extraRemoveLabel && onExtraRemove && (
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={onExtraRemove}
            >
              {extraRemoveLabel}
            </button>
          )}
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            aria-label={`删除此条目：${ownerLabel}`}
            onClick={onDeleteOwner}
          >
            删除此条目
          </button>
        </div>
      )}
    </div>
  );
}
