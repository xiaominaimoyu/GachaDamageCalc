// F52-F56 unverified timeline policy switches and result unverified breakdown.
// Only this panel and TimelineUnverifiedPanel show F52-F56 identifiers; all
// other timeline UI regions display the plain text "未核实".

import { useEffect, useState } from 'react';
import type { TimelineUnverifiedUse } from '../../engine/timeline';
import type { PolicyValue } from '../../schema/types';
import { TIMELINE_POLICY_COPY, policyOptionLabel } from './model';

export function TimelinePoliciesPanel({
  policies,
  hasUnresolvedError,
  unverifiedUses,
  onPolicyChange,
  onLocateItem,
}: {
  policies: Record<string, PolicyValue> | undefined;
  hasUnresolvedError: boolean;
  unverifiedUses: TimelineUnverifiedUse[];
  onPolicyChange: (key: string, value: string) => void;
  onLocateItem: (elementId: string) => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const [openTip, setOpenTip] = useState<string | null>(null);
  const isExpanded = expanded || hasUnresolvedError;

  useEffect(() => {
    if (openTip === null) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpenTip(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [openTip]);

  const usedCount = unverifiedUses.length;

  return (
    <section className="tl-subpanel" aria-labelledby="tl-policies-heading">
      <div className="tl-subpanel-head">
        <h3 id="tl-policies-heading" className="tl-subtitle">
          未核实的时间规则（F52–F56）
        </h3>
        <span className="chip" data-tone={usedCount > 0 ? 'warn' : undefined}>
          {usedCount > 0 ? `未核实 · 已涉及 ${usedCount} 项` : '未使用未核实的时间规则'}
        </span>
        <button
          type="button"
          className="btn btn-ghost btn-sm"
          aria-expanded={isExpanded}
          aria-controls="tl-policies-body"
          onClick={() => setExpanded(!isExpanded)}
        >
          {isExpanded ? '收起五项设置' : '展开五项设置'}
        </button>
      </div>

      <p className="tl-help">
        以下规则尚未经过游戏实测核对。用户显式填写的条目值始终优先；未填写时才按统一设置处理。
      </p>

      {usedCount > 0 && (
        <TimelineUnverifiedPanel uses={unverifiedUses} onLocateItem={onLocateItem} />
      )}

      {isExpanded && (
        <div id="tl-policies-body" className="tl-policy-list">
          {TIMELINE_POLICY_COPY.map((p) => {
            const rawVal = policies?.[p.key];
            const current =
              typeof rawVal === 'string' && p.options.some((o) => o.value === rawVal)
                ? rawVal
                : p.defaultValue;
            const tipOpen = openTip === p.ref;
            const tipId = `tl-policy-tip-${p.ref}`;
            return (
              <fieldset key={p.ref} className="tl-fieldset tl-policy-card">
                <legend className="tl-legend">
                  {p.ref} · {p.name}
                  <span className="chip tl-badge" data-tone="warn">
                    未核实
                  </span>
                </legend>
                <div className="tl-policy-meta">
                  <p className="tl-help">{p.shortTip}</p>
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm tl-tip-btn"
                    aria-label={`${p.ref} ${p.name}未核实，查看说明`}
                    aria-expanded={tipOpen}
                    aria-describedby={tipOpen ? tipId : undefined}
                    onClick={() => setOpenTip(tipOpen ? null : p.ref)}
                    onMouseEnter={() => setOpenTip(p.ref)}
                  >
                    说明
                  </button>
                </div>
                {tipOpen && (
                  <div
                    id={tipId}
                    className="tl-popover"
                    role="region"
                    aria-label={`${p.ref} 说明`}
                  >
                    <p>{p.detailTip}</p>
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      onClick={() => setOpenTip(null)}
                    >
                      关闭说明
                    </button>
                  </div>
                )}
                <div className="tl-radio-group">
                  {p.options.map((opt) => (
                    <label key={opt.value} className="tl-radio-row">
                      <input
                        type="radio"
                        name={`tl-policy-${p.key}`}
                        value={opt.value}
                        checked={current === opt.value}
                        onChange={() => onPolicyChange(p.key, opt.value)}
                      />
                      <span>{opt.label}</span>
                    </label>
                  ))}
                </div>
              </fieldset>
            );
          })}
        </div>
      )}
    </section>
  );
}

export function TimelineUnverifiedPanel({
  uses,
  onLocateItem,
}: {
  uses: TimelineUnverifiedUse[];
  onLocateItem: (elementId: string) => void;
}) {
  if (uses.length === 0) return null;
  return (
    <div className="tl-unverified-panel" aria-label="本次计算涉及的未核实规则">
      <ul className="tl-unverified-list">
        {uses.map((u) => {
          const def = TIMELINE_POLICY_COPY.find((p) => p.ref === u.ref);
          const valueLabel =
            u.value === 'mixed'
              ? '多个取值'
              : def
                ? policyOptionLabel(def.key, u.value)
                : u.value;
          return (
            <li key={`${u.ref}-${u.key}`} className="tl-unverified-item">
              <div className="tl-unverified-head">
                <span className="chip" data-tone="warn">
                  未核实
                </span>
                <strong>
                  {u.ref} · {def?.name ?? u.key} · 当前：{valueLabel}
                </strong>
              </div>
              {u.details && u.details.length > 0 && (
                <ul className="tl-unverified-details">
                  {u.details.map((d, idx) => {
                    const itemId = d.buffId ?? d.actionId ?? `item-${idx}`;
                    const sourceText = d.source === 'explicit' ? '你填写的值' : '统一设置';
                    const optLabel = def ? policyOptionLabel(def.key, d.value) : d.value;
                    return (
                      <li key={`${itemId}-${idx}`}>
                        <span>
                          {itemId}：{optLabel}（{sourceText}）
                        </span>
                      </li>
                    );
                  })}
                </ul>
              )}
              <div className="tl-locate-row">
                {u.actionIds.map((aid) => (
                  <button
                    key={`act-${aid}`}
                    type="button"
                    className="btn btn-ghost btn-sm"
                    aria-label={`定位到动作 ${aid}`}
                    onClick={() => onLocateItem(`tl-action-${aid}`)}
                  >
                    定位到动作 {aid}
                  </button>
                ))}
                {u.buffIds.map((bid) => (
                  <button
                    key={`buff-${bid}`}
                    type="button"
                    className="btn btn-ghost btn-sm"
                    aria-label={`定位到 Buff ${bid}`}
                    onClick={() => onLocateItem(`tl-buff-${bid}`)}
                  >
                    定位到 Buff {bid}
                  </button>
                ))}
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
