// Accessible confirmation dialog when deleting a rotation step, timeline action,
// hit, or effect stack track that is still referenced by timeline entries.

import { useEffect, useId, useRef, useState } from 'react';
import type { TimelineDependency } from './model';

export type DeleteChoice = 'keep-mark' | 'cascade' | 'cancel';

export interface TimelineDeleteDialogProps {
  open: boolean;
  targetLabel: string;
  dependencies: TimelineDependency[];
  onConfirm: (choice: 'keep-mark' | 'cascade') => void;
  onCancel: () => void;
}

export function TimelineDeleteDialog({
  open,
  targetLabel,
  dependencies,
  onConfirm,
  onCancel,
}: TimelineDeleteDialogProps) {
  const titleId = useId();
  const descId = useId();
  const dialogRef = useRef<HTMLDivElement>(null);
  const firstInputRef = useRef<HTMLInputElement>(null);
  const [prevOpen, setPrevOpen] = useState(open);
  const [choice, setChoice] = useState<DeleteChoice | null>(null);
  if (open !== prevOpen) {
    setPrevOpen(open);
    if (open) setChoice(null);
  }

  // Move focus inside when the dialog opens.
  useEffect(() => {
    if (!open) return;
    const frame = window.requestAnimationFrame(() => {
      firstInputRef.current?.focus();
    });
    return () => window.cancelAnimationFrame(frame);
  }, [open]);

  // Focus trap (Tab / Shift+Tab) and Escape cancellation.
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onCancel();
        return;
      }
      if (e.key !== 'Tab') return;
      const root = dialogRef.current;
      if (!root) return;
      const focusables = [...root.querySelectorAll<HTMLElement>(
        'button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
      )];
      if (focusables.length === 0) return;
      const first = focusables[0]!;
      const last = focusables[focusables.length - 1]!;
      if (e.shiftKey) {
        if (document.activeElement === first || !root.contains(document.activeElement)) {
          e.preventDefault();
          last.focus();
        }
      } else if (document.activeElement === last || !root.contains(document.activeElement)) {
        e.preventDefault();
        first.focus();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onCancel]);

  if (!open) return null;

  const submit = () => {
    if (choice === 'cancel') {
      onCancel();
    } else if (choice === 'keep-mark' || choice === 'cascade') {
      onConfirm(choice);
    }
  };

  return (
    <>
      <div className="drawer-scrim" onClick={onCancel} aria-hidden="true" />
      <div
        ref={dialogRef}
        className="tl-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={descId}
      >
        <h3 id={titleId} className="tl-dialog-title">
          确认删除「{targetLabel}」
        </h3>
        <p id={descId} className="tl-dialog-desc">
          仍有 {dependencies.length} 个时间轴条目引用了此对象。请选择处理方式（默认不预选）：
        </p>

        <fieldset className="tl-fieldset">
          <legend className="tl-legend">删除方式</legend>
          <label className="tl-radio-row">
            <input
              ref={firstInputRef}
              type="radio"
              name="tl-delete-choice"
              value="keep-mark"
              checked={choice === 'keep-mark'}
              onChange={() => setChoice('keep-mark')}
            />
            <span>保留相关条目并标记引用已失效（可稍后重新选择或删除）</span>
          </label>
          <label className="tl-radio-row">
            <input
              type="radio"
              name="tl-delete-choice"
              value="cascade"
              checked={choice === 'cascade'}
              onChange={() => setChoice('cascade')}
            />
            <span>同时删除相关条目（包含全部依赖项）</span>
          </label>
          <label className="tl-radio-row">
            <input
              type="radio"
              name="tl-delete-choice"
              value="cancel"
              checked={choice === 'cancel'}
              onChange={() => setChoice('cancel')}
            />
            <span>取消，不删除</span>
          </label>
        </fieldset>

        <div aria-live="polite" className="tl-dialog-live">
          {choice === 'cascade' && (
            <div className="tl-cascade-box">
              <p className="tl-cascade-summary">将一并删除 {dependencies.length} 个条目。</p>
              <ul className="tl-cascade-list">
                {dependencies.map((d) => (
                  <li key={d.id}>
                    <strong>{d.label}</strong>：{d.reason}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>

        <div className="tl-dialog-actions">
          <button type="button" className="btn btn-ghost" onClick={onCancel}>
            取消
          </button>
          <button
            type="button"
            className="btn btn-primary"
            disabled={choice === null}
            onClick={submit}
          >
            确认
          </button>
        </div>
      </div>
    </>
  );
}
