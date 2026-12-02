// Detail drawer for one zone: its decomposition, every active modifier's marginal
// contribution, and the provenance behind those records.

import { useEffect, useRef } from 'react';
import { addValue } from '../engine';
import type { ZoneDef, ZoneResult } from '../engine';
import type { Modifier } from '../schema/types';
import { Icon } from './controls';
import { fmtNum, fmtPct, ZONE_COLOR_SLOTS } from './lib';

const KIND_LABEL: Record<string, string> = {
  ingame: '游戏内读数',
  'wiki-crosscheck': '公开资料交叉核对',
  measured: '实测',
  'forum-crosscheck': '论坛交叉核对',
  'official-disclosure': '官方概率公示',
  placeholder: '示例占位',
};

export function ZoneDrawer({
  zone,
  def,
  slot,
  stepIndex,
  modifiers,
  inactive,
  onClose,
}: {
  zone: ZoneResult;
  def: ZoneDef | undefined;
  slot: number;
  stepIndex: number;
  modifiers: Map<string, Modifier>;
  inactive: { modifierId: string; reason: string }[];
  onClose: () => void;
}) {
  const closeRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    closeRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const sorted = [...zone.contributions].sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta));
  const peak = Math.max(...sorted.map((c) => Math.abs(c.delta)), 1e-9);
  const parts = zone.parts ?? [];
  const partPeak = Math.max(...parts.map((p) => Math.abs(p.value)), 1e-9);
  const isNumber = def?.format === 'number';
  // A pre-resolved zone (base value) has no marginal deltas: show the effective
  // input entries instead of a column of zeros.
  const showEntries = parts.length > 0 && sorted.every((c) => Math.abs(c.delta) < 1e-9);
  const entries = sorted
    .map((c) => modifiers.get(c.modifierId))
    .filter((m): m is Modifier => m !== undefined)
    .map((m) => ({ m, value: addValue(m) }))
    .sort((a, b) => Math.abs(b.value) - Math.abs(a.value));
  const entryPeak = Math.max(...entries.map((e) => Math.abs(e.value)), 1e-9);

  return (
    <>
      <div className="drawer-scrim" onClick={onClose} aria-hidden="true" />
      <aside
        className="drawer"
        data-slot={slot % ZONE_COLOR_SLOTS}
        role="dialog"
        aria-modal="true"
        aria-labelledby="drawer-title"
      >
        <header className="drawer-head">
          <div>
            <span className="eyebrow">
              第 {stepIndex + 1} 步 · 乘区 {String(slot + 1).padStart(2, '0')}
              {def ? ` · ${def.sourceRefs.join(' / ')}` : ''}
            </span>
            <h2 className="drawer-title" id="drawer-title">{zone.label}</h2>
            <p className="drawer-value num">{isNumber ? fmtNum(zone.value, 2) : `×${fmtNum(zone.value, 6)}`}</p>
          </div>
          <span className="spacer" />
          <button type="button" className="btn btn-ghost btn-icon" aria-label="关闭明细" onClick={onClose} ref={closeRef}>
            <Icon name="close" />
          </button>
        </header>

        <div className="drawer-body">
          {zone.expr !== undefined && (
            <section aria-label="算式">
              <span className="deck-group-title"><span className="deck-dot" /> 算式</span>
              <p className="drawer-expr num">{zone.expr}</p>
            </section>
          )}
          {inactive.length > 0 && (
            <section aria-label="未生效增益">
              <span className="deck-group-title"><span className="deck-dot" /> 未生效增益 · {inactive.length} 项</span>
              <ul className="inactive-list">
                {inactive.map((u) => (
                  <li key={u.modifierId}>
                    <span>{modifiers.get(u.modifierId)?.label ?? u.modifierId}</span>
                    <span className="inactive-reason">条件未满足：{u.reason}</span>
                  </li>
                ))}
              </ul>
            </section>
          )}
          {parts.length > 0 && (
            <section aria-label="数值构成">
              <span className="deck-group-title"><span className="deck-dot" /> 数值构成</span>
              <div className="parts">
                {parts.map((p) => (
                  <div className="part-row" key={p.label}>
                    <span>{p.label}</span>
                    <span className="num">{fmtNum(p.value, 2)}</span>
                    <svg className="part-bar" aria-hidden="true">
                      <rect className="part-bar-rail" x="0" y="2" width="100%" height="2" />
                      <rect className="part-bar-fill" x="0" y="0" width={`${(Math.abs(p.value) / partPeak) * 100}%`} height="6" />
                    </svg>
                  </div>
                ))}
              </div>
            </section>
          )}

          <section aria-label={showEntries ? '生效词条' : '增益贡献'}>
            <span className="deck-group-title">
              <span className="deck-dot" /> {showEntries ? '生效词条' : '增益贡献'} · {sorted.length} 项
            </span>
            {sorted.length === 0 ? (
              <p className="empty">该乘区在此步没有生效的增益。</p>
            ) : showEntries ? (
              <div className="contrib">
                {entries.map(({ m, value }) => (
                  <div className="contrib-row" key={m.id} data-sign={value < 0 ? 'neg' : 'pos'}>
                    <span className="contrib-label">
                      <span className="contrib-name">{m.label}</span>
                      <span className="contrib-id">{m.id}</span>
                    </span>
                    <span className="contrib-delta">
                      {m.target.endsWith('Flat') ? fmtNum(value, 1) : fmtPct(value)}
                    </span>
                    <svg className="contrib-bar" aria-hidden="true">
                      <rect className="contrib-bar-fill" x="0" y="0" width={`${(Math.abs(value) / entryPeak) * 100}%`} height="3" />
                    </svg>
                  </div>
                ))}
              </div>
            ) : (
              <div className="contrib">
                {sorted.map((c) => {
                  const m = modifiers.get(c.modifierId);
                  const width = (Math.abs(c.delta) / peak) * 100;
                  return (
                    <div className="contrib-row" key={c.modifierId} data-sign={c.delta < 0 ? 'neg' : 'pos'}>
                      <span className="contrib-label">
                        <span className="contrib-name">{m?.label ?? c.modifierId}</span>
                        <span className="contrib-id">{c.modifierId}</span>
                      </span>
                      <span className="contrib-delta">
                        {c.delta >= 0 ? '+' : ''}
                        {fmtNum(c.delta, 4)}
                      </span>
                      <svg className="contrib-bar" aria-hidden="true">
                        <rect className="contrib-bar-fill" x="0" y="0" width={`${width}%`} height="3" />
                      </svg>
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          {sorted.length > 0 && (
            <section className="provenance" aria-label="来源">
              <span className="deck-group-title"><span className="deck-dot" /> 来源与置信度</span>
              {sorted.slice(0, 12).map((c) => {
                const m = modifiers.get(c.modifierId);
                if (!m) return null;
                const p = m.provenance;
                return (
                  <p className="provenance-item" key={`prov-${c.modifierId}`}>
                    <strong>{m.label}</strong>
                    <br />
                    {p.sources.map((s) => KIND_LABEL[s.kind] ?? s.kind).join(' · ')} · {p.confidence} · {p.status} · 版本{' '}
                    {p.gameVersion}
                    {m.stacks ? ` · 层数 ${m.stacks.default}/${m.stacks.max}` : ''}
                    {m.op === 'add' ? ` · 数值 ${fmtPct(m.value)}` : ` · 数值 ${m.value}`}
                  </p>
                );
              })}
            </section>
          )}
        </div>
      </aside>
    </>
  );
}