// Visual timeline tracks (presenceBlocks, action markers, draggable window buff
// blocks, step-function stack curve), selected hit/time detail panel, and
// equivalent paginated accessible table. Uses SVG geometry rather than inline
// style attributes to comply with strict CSP.

import { useMemo, useRef, useState } from 'react';
import type {
  TimelineHitResult,
  TimelineResult,
} from '../../engine/timeline';
import type { CalcMode } from '../../engine/types';
import type { Ms, TimelineSpec } from '../../schema/timeline';
import type { Id } from '../../schema/types';
import { fmtInt } from '../lib';
import {
  BLOCKED_REASON_LABEL,
  clampWindowDrag,
  formatTimeWithUnit,
  type TimelineBlockVM,
  type TimelineMarkerVM,
  type TimelineTableRowVM,
  type TimelineTrackVM,
  type TimelineUnit,
} from './model';

const MAX_VISIBLE_BLOCKS = 500;
const TABLE_PAGE_SIZE = 100;

export type SelectedTimelineTarget =
  | { basis: 'hit'; actionId: Id; hitId: Id }
  | { basis: 'time'; timeMs: Ms; isCycleEnd: boolean };

export function TimelineTrackView({
  timeline,
  result,
  tracks,
  tableRows,
  unit,
  mode,
  localInvalid,
  onDragWindowBuff,
  onFocusBuffForm,
  onFocusItem,
  onOpenHitZone,
  onAnnounce,
}: {
  timeline: TimelineSpec;
  result: TimelineResult | undefined;
  tracks: TimelineTrackVM[];
  tableRows: TimelineTableRowVM[];
  unit: TimelineUnit;
  mode: CalcMode;
  localInvalid: boolean;
  onDragWindowBuff: (buffId: string, startMs: Ms, endMs: Ms, undoTag: string) => void;
  onFocusBuffForm: (buffId: string, field: 'trigger') => void;
  onFocusItem: (elementId: string) => void;
  onOpenHitZone: (hit: TimelineHitResult, zoneKey: string, triggerEl: HTMLElement | null) => void;
  onAnnounce: (msg: string) => void;
}) {
  const durationMs = Math.max(timeline.durationMs, 1);
  const [rangeSlice, setRangeSlice] = useState(0);
  const [tablePage, setTablePage] = useState(1);
  const [selectedTarget, setSelectedTarget] = useState<SelectedTimelineTarget | null>(null);
  const [highlightedBuffId, setHighlightedBuffId] = useState<string | null>(null);
  const dragSeqRef = useRef(0);
  const keySeqRef = useRef(0);
  const dragRef = useRef<{
    buffId: string;
    mode: 'move' | 'resize';
    originX: number;
    trackWidth: number;
    origStart: Ms;
    origEnd: Ms;
    undoTag: string;
  } | null>(null);

  const totalBlocks = useMemo(
    () => tracks.reduce((sum, t) => sum + t.blocks.length, 0),
    [tracks],
  );
  const rangeSlices = Math.max(1, Math.ceil(totalBlocks / MAX_VISIBLE_BLOCKS));
  const safeSlice = Math.min(rangeSlice, rangeSlices - 1);
  const sliceSpan = Math.ceil(durationMs / rangeSlices);
  const viewStartMs = safeSlice * sliceSpan;
  const viewEndMs = Math.min(durationMs, (safeSlice + 1) * sliceSpan);
  const viewSpan = Math.max(viewEndMs - viewStartMs, 1);

  const totalPages = Math.max(1, Math.ceil(tableRows.length / TABLE_PAGE_SIZE));
  const safePage = Math.min(tablePage, totalPages);
  const pageRows = tableRows.slice((safePage - 1) * TABLE_PAGE_SIZE, safePage * TABLE_PAGE_SIZE);

  const pct = (ms: number): number =>
    Math.min(100, Math.max(0, ((ms - viewStartMs) / viewSpan) * 100));

  const authoredWindowOf = (buffId: Id): { startMs: Ms; endMs: Ms } | null => {
    const buff = timeline.buffs.find((b) => b.id === buffId);
    if (!buff || buff.trigger.kind !== 'window') return null;
    return { startMs: buff.trigger.startMs, endMs: buff.trigger.endMs };
  };

  const startPointerDrag = (
    e: React.PointerEvent<HTMLElement>,
    block: TimelineBlockVM,
    dragMode: 'move' | 'resize',
  ) => {
    if (!block.draggable) return;
    const win = authoredWindowOf(block.buffId);
    if (!win) return;
    const trackEl = e.currentTarget.closest('.tl-track-lane') as HTMLElement | null;
    const trackWidth = trackEl?.getBoundingClientRect().width || 400;
    dragSeqRef.current += 1;
    dragRef.current = {
      buffId: block.buffId,
      mode: dragMode,
      originX: e.clientX,
      trackWidth,
      origStart: win.startMs,
      origEnd: win.endMs,
      undoTag: `timeline.drag.${block.buffId}.${dragSeqRef.current}`,
    };
    e.currentTarget.setPointerCapture?.(e.pointerId);
  };

  const movePointerDrag = (e: React.PointerEvent<HTMLElement>) => {
    const d = dragRef.current;
    if (!d) return;
    const dx = e.clientX - d.originX;
    const deltaMs = Math.round((dx / Math.max(d.trackWidth, 1)) * viewSpan);
    const clamped = clampWindowDrag(d.origStart, d.origEnd, deltaMs, d.mode, durationMs);
    if (!clamped) return;
    onDragWindowBuff(d.buffId, clamped.startMs, clamped.endMs, d.undoTag);
  };

  const endPointerDrag = () => {
    dragRef.current = null;
  };

  const handleWindowKeyDown = (e: React.KeyboardEvent, block: TimelineBlockVM) => {
    if (!block.draggable) return;
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    e.preventDefault();
    const win = authoredWindowOf(block.buffId);
    if (!win) return;
    const step = e.shiftKey ? 1000 : 100;
    const delta = e.key === 'ArrowRight' ? step : -step;
    const clamped = clampWindowDrag(win.startMs, win.endMs, delta, 'move', durationMs);
    if (!clamped) return;
    keySeqRef.current += 1;
    onDragWindowBuff(
      block.buffId,
      clamped.startMs,
      clamped.endMs,
      `timeline.keymove.${block.buffId}.${keySeqRef.current}`,
    );
    onAnnounce(
      `${block.label} 已移动至 ${formatTimeWithUnit(clamped.startMs, unit)} 至 ${formatTimeWithUnit(clamped.endMs, unit)}`,
    );
  };

  const selectMarker = (marker: TimelineMarkerVM) => {
    if (marker.hitId) {
      setSelectedTarget({ basis: 'hit', actionId: marker.actionId, hitId: marker.hitId });
    } else {
      setSelectedTarget({
        basis: 'time',
        timeMs: marker.timeMs,
        isCycleEnd: marker.timeMs >= timeline.durationMs,
      });
    }
  };

  // Resolve live hit detail from latest result so edits/undos never show stale data.
  const resolvedHit: TimelineHitResult | undefined = useMemo(() => {
    if (!selectedTarget || selectedTarget.basis !== 'hit') return undefined;
    if (!result?.ok || localInvalid) return undefined;
    const act = result.actions.find((a) => a.actionId === selectedTarget.actionId);
    return act?.hits.find((h) => h.hitId === selectedTarget.hitId);
  }, [selectedTarget, result, localInvalid]);

  const switchRange = (nextSlice: number) => {
    const clamped = Math.max(0, Math.min(rangeSlices - 1, nextSlice));
    setRangeSlice(clamped);
    const s = clamped * sliceSpan;
    const e = Math.min(durationMs, (clamped + 1) * sliceSpan);
    onAnnounce(`当前时间范围：${formatTimeWithUnit(s, unit)} 至 ${formatTimeWithUnit(e, unit)}`);
  };

  const switchPage = (nextPage: number) => {
    const clamped = Math.max(1, Math.min(totalPages, nextPage));
    setTablePage(clamped);
    onAnnounce(`第 ${clamped} 页 / 共 ${totalPages} 页`);
  };

  return (
    <div className="tl-visual-wrap">
      <div className="tl-subpanel-head">
        <h3 className="tl-subtitle">时间轴轨道</h3>
        <span className="tl-help">
          范围：{formatTimeWithUnit(viewStartMs, unit)} – {formatTimeWithUnit(viewEndMs, unit)}
        </span>
        <button
          type="button"
          className="btn btn-ghost btn-sm"
          onClick={() =>
            setSelectedTarget({
              basis: 'time',
              timeMs: timeline.durationMs,
              isCycleEnd: true,
            })
          }
        >
          查看周期末尾状态
        </button>
      </div>

      {rangeSlices > 1 && (
        <div className="tl-range-bar" role="group" aria-label="时间范围切换">
          <span className="tl-help">当前只显示部分时间范围，请切换时间范围查看其余内容。</span>
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            disabled={safeSlice <= 0}
            onClick={() => switchRange(safeSlice - 1)}
          >
            上一段范围
          </button>
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            disabled={safeSlice >= rangeSlices - 1}
            onClick={() => switchRange(safeSlice + 1)}
          >
            下一段范围
          </button>
        </div>
      )}

      <div className="tl-tracks-scroll" role="region" aria-label="时间轴轨道图">
        {tracks.map((track) => {
          const visibleBlocks = track.blocks
            .filter((b) => b.endMs > viewStartMs && b.startMs < viewEndMs)
            .slice(0, MAX_VISIBLE_BLOCKS);

          return (
            <div key={track.id} className="tl-track" data-kind={track.kind}>
              <div className="tl-track-label">
                <span>{track.label}</span>
                {track.hasStacking && (
                  <span className="tl-help">
                    这里的层数上限只用于你输入的时间轴，不代表该效应在游戏中的上限。
                  </span>
                )}
              </div>

              <div className="tl-track-lane">
                {/* Presence track: reads presenceBlocks exclusively; blocks is empty */}
                {track.kind === 'presence' && (
                  <div className="tl-presence-row">
                    {track.presenceBlocks.length === 0 ? (
                      <span className="tl-help">暂无在场区间</span>
                    ) : (
                      track.presenceBlocks.map((pb, idx) => (
                        <span
                          key={`${pb.characterId}-${idx}`}
                          className="tl-presence-block"
                          aria-label={`${pb.label}，${formatTimeWithUnit(pb.startMs, unit)} 至 ${formatTimeWithUnit(pb.endMs, unit)} 在场`}
                        >
                          {pb.label} 在场（{formatTimeWithUnit(pb.startMs, unit)} – {formatTimeWithUnit(pb.endMs, unit)}）
                        </span>
                      ))
                    )}
                  </div>
                )}

                {/* Action track markers */}
                {track.kind === 'actions' && (
                  <div className="tl-marker-row">
                    {track.markers.length === 0 ? (
                      <span className="tl-help">暂无动作</span>
                    ) : (
                      track.markers.map((m) => (
                        <button
                          key={m.id}
                          type="button"
                          className={`tl-marker tl-marker-${m.type}${m.invalidRef ? ' tl-invalid-box' : ''}`}
                          aria-label={`${m.label}，${formatTimeWithUnit(m.timeMs, unit)}，${m.hitId ? '命中' : m.kind ?? m.type}`}
                          onFocus={() => selectMarker(m)}
                          onMouseEnter={() => selectMarker(m)}
                          onClick={() => selectMarker(m)}
                        >
                          <span className="tl-marker-shape" aria-hidden="true">
                            {m.type === 'switch' ? '⇄' : m.type === 'trigger' ? '◆' : '●'}
                          </span>
                          <span>{m.label}</span>
                          <span className="num">{formatTimeWithUnit(m.timeMs, unit)}</span>
                          {m.unverified && (
                            <span className="chip" data-tone="warn">
                              未核实
                            </span>
                          )}
                          {m.invalidRef && (
                            <span className="chip" data-tone="bad">
                              引用已失效
                            </span>
                          )}
                        </button>
                      ))
                    )}
                  </div>
                )}

                {/* Buff track blocks + SVG timeline bar & step-function stack curve */}
                {track.kind === 'buffs' && (
                  <div className="tl-buff-lane">
                    <svg
                      className="tl-lane-svg"
                      viewBox="0 0 1000 28"
                      preserveAspectRatio="none"
                      aria-hidden="true"
                    >
                      <line x1="0" y1="26" x2="1000" y2="26" className="tl-svg-axis" />
                      {visibleBlocks.map((b) => {
                        const x1 = pct(b.startMs) * 10;
                        const x2 = pct(b.endMs) * 10;
                        const w = Math.max(4, x2 - x1);
                        return (
                          <rect
                            key={b.id}
                            x={x1}
                            y={4}
                            width={w}
                            height={18}
                            rx={3}
                            className={
                              highlightedBuffId === b.buffId
                                ? 'tl-svg-block tl-svg-block-active'
                                : 'tl-svg-block'
                            }
                          />
                        );
                      })}
                    </svg>

                    <div className="tl-block-list">
                      {visibleBlocks.map((b) => (
                        <div
                          key={b.id}
                          className={`tl-block-chip${highlightedBuffId === b.buffId ? ' is-highlighted' : ''}`}
                        >
                          <button
                            type="button"
                            className="tl-block-btn"
                            aria-label={[
                              b.label,
                              `${formatTimeWithUnit(b.startMs, unit)}–${formatTimeWithUnit(b.endMs, unit)}`,
                              `${b.stacks} 层`,
                              b.clampedToCycleEnd ? '显示至周期结束' : '',
                              b.unverified ? '未核实' : '',
                            ]
                              .filter(Boolean)
                              .join(' ')}
                            onFocus={() => setHighlightedBuffId(b.buffId)}
                            onBlur={() => setHighlightedBuffId(null)}
                            onMouseEnter={() => setHighlightedBuffId(b.buffId)}
                            onMouseLeave={() => setHighlightedBuffId(null)}
                            onPointerDown={(e) => startPointerDrag(e, b, 'move')}
                            onPointerMove={movePointerDrag}
                            onPointerUp={endPointerDrag}
                            onPointerCancel={endPointerDrag}
                            onLostPointerCapture={endPointerDrag}
                            onKeyDown={(e) => handleWindowKeyDown(e, b)}
                            onClick={() => onFocusItem(`tl-buff-${b.buffId}`)}
                          >
                            <span>{b.label}</span>
                            <span className="num">
                              {formatTimeWithUnit(b.startMs, unit)}–{formatTimeWithUnit(b.endMs, unit)}
                            </span>
                            <span className="chip">{b.stacks} 层</span>
                            {b.clampedToCycleEnd && <span className="chip">显示至周期结束</span>}
                            {b.unverified && (
                              <span className="chip" data-tone="warn">
                                未核实
                              </span>
                            )}
                          </button>

                          {b.draggable ? (
                            <button
                              type="button"
                              className="btn btn-ghost btn-sm tl-resize-handle"
                              aria-label={`调结束：${b.label} 结束时间`}
                              onPointerDown={(e) => startPointerDrag(e, b, 'resize')}
                              onPointerMove={movePointerDrag}
                              onPointerUp={endPointerDrag}
                              onPointerCancel={endPointerDrag}
                              onLostPointerCapture={endPointerDrag}
                              onClick={() => onFocusBuffForm(b.buffId, 'trigger')}
                            >
                              调结束
                            </button>
                          ) : (
                            <button
                              type="button"
                              className="btn btn-ghost btn-sm"
                              onClick={() => onFocusBuffForm(b.buffId, 'trigger')}
                            >
                              {b.triggerKind === 'at' ? '编辑触发时刻' : '编辑触发条件'}
                            </button>
                          )}
                        </div>
                      ))}
                    </div>

                    {/* Step-function stack curve for stacking buffs */}
                    {track.hasStacking && visibleBlocks.length > 0 && (
                      <div className="tl-step-curve-wrap">
                        <span className="tl-help">
                          阶梯曲线：层数在变化时刻直接改变，变化之间保持不变。
                        </span>
                        <svg
                          className="tl-step-curve"
                          viewBox="0 0 1000 40"
                          preserveAspectRatio="none"
                          aria-hidden="true"
                        >
                          <polyline
                            fill="none"
                            className="tl-step-polyline"
                            points={(() => {
                              const maxS = Math.max(track.maxStacks ?? 1, 1);
                              const pts: string[] = ['0,38'];
                              for (const b of visibleBlocks) {
                                const x1 = (pct(b.startMs) * 10).toFixed(1);
                                const x2 = (pct(b.endMs) * 10).toFixed(1);
                                const y = (38 - (Math.min(b.stacks, maxS) / maxS) * 32).toFixed(1);
                                pts.push(`${x1},38`, `${x1},${y}`, `${x2},${y}`, `${x2},38`);
                              }
                              pts.push('1000,38');
                              return pts.join(' ');
                            })()}
                          />
                        </svg>
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {/* Selected hit / moment detail (always resolved from latest result) */}
      {selectedTarget && (selectedTarget.basis !== 'hit' || resolvedHit) && (
        <section className="tl-detail-card" aria-label="所选时刻详情">
          {selectedTarget.basis === 'hit' && resolvedHit ? (
            <>
              <div className="tl-detail-head">
                <h4>
                  {formatTimeWithUnit(resolvedHit.hitAtMs, unit)} · 本次命中结算时
                </h4>
                <span className="num">
                  伤害：{localInvalid || !result?.ok ? '—' : fmtInt(resolvedHit.damage[mode])}
                </span>
              </div>
              <p className="tl-help">
                已满足开关、标签和条件。是否计入某个乘区，以乘区明细为准。
              </p>
              <div className="tl-detail-cols">
                <div>
                  <strong>已生效 Buff（{resolvedHit.appliedBuffIds.length}）</strong>
                  {resolvedHit.appliedBuffIds.length === 0 ? (
                    <p className="tl-help">无</p>
                  ) : (
                    <ul>
                      {resolvedHit.appliedBuffIds.map((id) => {
                        const st = resolvedHit.activeBuffs.find((a) => a.buffId === id);
                        return (
                          <li key={id}>
                            {id}
                            {st ? `（${st.stacks} 层）` : ''}
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </div>
                <div>
                  <strong>时间上生效但未作用于本次命中（{resolvedHit.blockedBuffs.length}）</strong>
                  {resolvedHit.blockedBuffs.length === 0 ? (
                    <p className="tl-help">无</p>
                  ) : (
                    <ul>
                      {resolvedHit.blockedBuffs.map((bb, idx) => (
                        <li key={`${bb.buffId}-${idx}`}>
                          {bb.buffId}：{BLOCKED_REASON_LABEL[bb.reason] ?? bb.reason}
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </div>
              {resolvedHit.step.zonesByMode[mode].length > 0 && (
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={(e) => {
                    const firstZone = resolvedHit.step.zonesByMode[mode][0];
                    if (firstZone) {
                      onOpenHitZone(resolvedHit, firstZone.key, e.currentTarget);
                    }
                  }}
                >
                  查看本次命中的乘区
                </button>
              )}
            </>
          ) : selectedTarget.basis === 'time' && selectedTarget.isCycleEnd ? (
            <p className="tl-help">
              {formatTimeWithUnit(selectedTarget.timeMs, unit)} · 周期结束时的状态。本周期已结束，时间轴 Buff 均已失效。此时刻不结算伤害。
            </p>
          ) : selectedTarget.basis === 'time' ? (
            <h4>{formatTimeWithUnit(selectedTarget.timeMs, unit)} · 该时刻全部事件处理后</h4>
          ) : null}
        </section>
      )}

      {/* Equivalent accessible table (paginated, 100 rows per page) */}
      <div className="tl-table-wrap">
        <table className="tl-table">
          <caption>时间轴等价明细表（在场角色、动作、命中、Buff、层数与失效引用）</caption>
          <thead>
            <tr>
              <th scope="col">类别</th>
              <th scope="col">名称</th>
              <th scope="col">开始</th>
              <th scope="col">结束</th>
              <th scope="col">层数</th>
              <th scope="col">结束原因</th>
              <th scope="col">状态</th>
              <th scope="col">操作</th>
            </tr>
          </thead>
          <tbody>
            {pageRows.length === 0 ? (
              <tr>
                <td colSpan={8} className="tl-help">
                  当前时间轴暂无条目。
                </td>
              </tr>
            ) : (
              pageRows.map((row) => (
                <tr key={row.id}>
                  <td>{row.category}</td>
                  <td>{row.label}</td>
                  <td className="num">
                    {row.startMs === null ? '—' : formatTimeWithUnit(row.startMs, unit)}
                  </td>
                  <td className="num">
                    {row.endMs === null ? '—' : formatTimeWithUnit(row.endMs, unit)}
                  </td>
                  <td className="num">{row.stacks !== undefined ? `${row.stacks} 层` : '—'}</td>
                  <td>{row.endReason ?? '—'}</td>
                  <td>
                    {row.invalidRef ? (
                      <span className="chip" data-tone="bad">
                        引用已失效
                      </span>
                    ) : row.unverified ? (
                      <span className="chip" data-tone="warn">
                        未核实
                      </span>
                    ) : (
                      '正常'
                    )}
                  </td>
                  <td>
                    {row.targetElementId ? (
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm"
                        onClick={() => onFocusItem(row.targetElementId!)}
                      >
                        定位
                      </button>
                    ) : (
                      '—'
                    )}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>

        {totalPages > 1 && (
          <nav className="tl-pagination" aria-label="时间轴表格分页">
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              disabled={safePage <= 1}
              onClick={() => switchPage(safePage - 1)}
            >
              上一页
            </button>
            <span>
              第 {safePage} 页 / 共 {totalPages} 页
            </span>
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              disabled={safePage >= totalPages}
              onClick={() => switchPage(safePage + 1)}
            >
              下一页
            </button>
          </nav>
        )}
      </div>
    </div>
  );
}
