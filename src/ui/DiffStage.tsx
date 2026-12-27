// Before/after comparison panel. Snapshots live in memory only: refreshing the
// page clears them, so no user build is written to browser storage.

import { useState } from 'react';
import type { CalcMode } from '../engine';
import { diffResults } from './diff';
import type { ModeDiff, Snapshot } from './diff';
import { fmtInt, fmtNum } from './lib';

const MODES: { key: CalcMode; label: string }[] = [
  { key: 'noCrit', label: '未暴击' },
  { key: 'crit', label: '暴击' },
  { key: 'expected', label: '期望' },
];

function DiffCell({ d }: { d: ModeDiff }) {
  if (d.status === 'same') return <span className="diff-same">＝ 0</span>;
  const sign = d.status === 'add' ? '+' : '−';
  const glyph = d.status === 'add' ? '▲' : '▼';
  const pct = d.percent === null ? '' : ` (${sign}${fmtNum(Math.abs(d.percent), 1)}%)`;
  return (
    <span className={d.status === 'add' ? 'diff-add' : 'diff-minus'}>
      {glyph} {sign}
      {fmtInt(Math.abs(d.delta))}
      {pct}
    </span>
  );
}

export function DiffStage({
  snapshots,
  onCapture,
  onDelete,
  timelineActive = false,
}: {
  snapshots: Snapshot[];
  onCapture: () => void;
  onDelete: (id: string) => void;
  timelineActive?: boolean;
}) {
  const [aId, setAId] = useState<string | null>(null);
  const [bId, setBId] = useState<string | null>(null);
  const a = snapshots.find((s) => s.id === aId);
  const b = snapshots.find((s) => s.id === bId);
  const diff = a && b && a.id !== b.id ? diffResults(a.result, b.result) : undefined;

  return (
    <section className="diff-stage" aria-label="结果对照">
      <div className="diff-head">
        <span className="deck-group-title"><span className="deck-dot" /> 结果对照</span>
        <button type="button" className="btn" onClick={onCapture}>存为对照</button>
      </div>
      {timelineActive && (
        <p className="notice" data-tone="info">
          静态快照：此面板显示静态快照结果，未使用时间轴。
        </p>
      )}
      {snapshots.length === 0 ? (
        <p className="diff-empty">还没有对照快照。改一件声骸前后各存一次，再选「前 / 后」即可看到差值。</p>
      ) : (
        <ul className="diff-list">
          {snapshots.map((s) => (
            <li key={s.id}>
              <span className="diff-label">{s.label}</span>
              <span className="num diff-total">{fmtInt(s.result.totalCrit)}</span>
              <button type="button" className="btn btn-ghost" aria-pressed={aId === s.id} aria-label={`设为前 ${s.label}`} onClick={() => setAId(s.id)}>前</button>
              <button type="button" className="btn btn-ghost" aria-pressed={bId === s.id} aria-label={`设为后 ${s.label}`} onClick={() => setBId(s.id)}>后</button>
              <button type="button" className="btn btn-ghost btn-icon" aria-label={`删除 ${s.label}`} onClick={() => onDelete(s.id)}>×</button>
            </li>
          ))}
        </ul>
      )}
      {diff && (
        <>
          {diff.rotationChanged && (
            <p className="diff-note">输出轴已变化：步数不同，逐行差值只作参考，以总计为准。</p>
          )}
          <div className="table-wrap">
            <table aria-label="对照差值">
              <thead>
                <tr>
                  <th scope="col">项目</th>
                  {MODES.map((m) => <th scope="col" key={m.key}>{m.label}</th>)}
                </tr>
              </thead>
              <tbody>
                <tr>
                  <th scope="row">总计</th>
                  {MODES.map((m) => <td key={m.key}><DiffCell d={diff.total[m.key]} /></td>)}
                </tr>
                {diff.steps.map((s) => (
                  <tr key={s.stepIndex}>
                    <th scope="row">
                      第 {s.stepIndex + 1} 步
                      {s.kind === 'added' ? '（新增）' : s.kind === 'removed' ? '（移除）' : ''}
                    </th>
                    {MODES.map((m) => <td key={m.key}><DiffCell d={s.modes[m.key]} /></td>)}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </section>
  );
}