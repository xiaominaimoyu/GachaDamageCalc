// Calibration records: an in-game number next to the live estimate. The error is
// descriptive only — this panel never claims a case has passed.

import type { CalcMode, CalcResult } from '../engine';
import { Field, Icon, Select } from './controls';
import { fmtInt, fmtSignedPct } from './lib';

export interface CalibRecord {
  id: string;
  label: string;
  observed: number | null;
  stepIndex: number;
  note: string;
}

export const SEED_RECORDS: CalibRecord[] = [
  { id: 'M01', label: '第 1 发 · 龙喷末段', observed: 725445, stepIndex: 1, note: '逆境深塔 Lv.100，非标准用例；条件见 docs/m2/实测校准.md' },
  { id: 'M02', label: '第 2 发 · 龙喷末段', observed: 890997, stepIndex: 1, note: '同上；隐世回光与 S3 层数当时未确认' },
  { id: 'M03', label: '第 3 发 · 第二轮', observed: 851609, stepIndex: 1, note: '同上；星域与同奏按口述计入' },
];

function band(error: number | null): 'none' | 'near' | 'mid' | 'far' {
  if (error === null) return 'none';
  const a = Math.abs(error);
  if (a <= 0.03) return 'near';
  if (a <= 0.1) return 'mid';
  return 'far';
}

const BAND_TEXT: Record<string, string> = {
  none: '待录入实测',
  near: '偏差 ≤ 3%',
  mid: '偏差 ≤ 10%',
  far: '偏差 > 10%',
};

export function CalibrationPanel({
  result,
  altResult,
  mode,
  stepCount,
  records,
  onChange,
  onAdd,
  onRemove,
  onSeed,
  timelineActive = false,
}: {
  result: CalcResult;
  altResult: CalcResult;
  mode: CalcMode;
  stepCount: number;
  records: CalibRecord[];
  onChange: (id: string, patch: Partial<CalibRecord>) => void;
  onAdd: () => void;
  onRemove: (id: string) => void;
  onSeed: () => void;
  timelineActive?: boolean;
}) {
  const estimateFor = (index: number): number | null => {
    if (!result.ok) return null;
    const s = result.steps[Math.min(Math.max(index, 0), result.steps.length - 1)];
    return s ? s.single[mode] : null;
  };
  const altEstimateFor = (index: number): number | null => {
    if (!altResult.ok) return null;
    const s = altResult.steps[Math.min(Math.max(index, 0), altResult.steps.length - 1)];
    return s ? s.single[mode] : null;
  };

  return (
    <section className="panel reveal reveal-5" id="calibration" aria-labelledby="calib-title">
      <header className="panel-head">
        <span className="panel-index">04</span>
        <h2 className="panel-title" id="calib-title">对照记录</h2>
        <span className="spacer" />
        <button type="button" className="btn btn-ghost btn-sm" onClick={onSeed}>
          <Icon name="flask" /> 载入文档三发
        </button>
        <button type="button" className="btn btn-primary btn-sm" onClick={onAdd}>
          <Icon name="plus" /> 新增记录
        </button>
      </header>

      {timelineActive && (
        <p className="notice" data-tone="info">
          静态快照：此面板显示静态快照结果，未使用时间轴。
        </p>
      )}
      <p className="tiny muted calib-lede">
        把游戏内读到的完整位数填进来，立即看到当前条件下的偏差。
        <strong> 偏差只是描述，不构成验收判定</strong>；是否通过由项目所有者决定。截图留在本机，不进仓库。
      </p>

      {records.length === 0 ? (
        <p className="empty">还没有对照记录。新增一条，或载入文档里那三发非标准用例。</p>
      ) : (
        <div className="calib-grid">
          {records.map((r) => {
            const estimate = estimateFor(r.stepIndex);
            const error = estimate !== null && r.observed !== null && r.observed !== 0 ? (estimate - r.observed) / r.observed : null;
            const b = band(error);
            const altEstimate = altEstimateFor(r.stepIndex);
            const altError =
              altEstimate !== null && r.observed !== null && r.observed !== 0 ? (altEstimate - r.observed) / r.observed : null;
            return (
              <article className="calib-card" key={r.id} data-slot={r.stepIndex % 8}>
                <header className="calib-head">
                  <span className="calib-id">{r.id}</span>
                  <span className="spacer" />
                  <button
                    type="button"
                    className="btn btn-ghost btn-icon btn-sm"
                    aria-label={`删除记录 ${r.id}`}
                    onClick={() => onRemove(r.id)}
                  >
                    <Icon name="trash" />
                  </button>
                </header>
                <input
                  className="input"
                  name={`calib-${r.id}-label`}
                  value={r.label}
                  maxLength={200}
                  aria-label={`记录 ${r.id} 名称`}
                  onChange={(e) => onChange(r.id, { label: e.target.value })}
                />
                <p className="calib-error num" data-band={b}>
                  {error === null ? '—' : fmtSignedPct(error)}
                </p>
                <span className="chip" data-tone={b === 'near' ? 'ok' : b === 'mid' ? 'warn' : b === 'far' ? 'bad' : undefined}>
                  {BAND_TEXT[b]}
                </span>
                <div className="calib-nums">
                  <span>估算 {estimate === null ? '—' : fmtInt(estimate)}</span>
                  <span>实测 {r.observed === null ? '—' : fmtInt(r.observed)}</span>
                </div>
                <p className="tiny muted calib-alt">
                  另一 S6 口径误差{' '}
                  <span className="num" data-band={band(altError)}>
                    {altError === null ? '—' : fmtSignedPct(altError)}
                  </span>
                </p>
                <Field label="实测数字">
                  <input
                    className="input num"
                    name={`calib-${r.id}-observed`}
                    type="number"
                    inputMode="numeric"
                    value={r.observed ?? ''}
                    placeholder="完整位数"
                    aria-label={`记录 ${r.id} 实测数字`}
                    onChange={(e) => {
                      const raw = e.target.value;
                      onChange(r.id, { observed: raw === '' ? null : Number(raw) });
                    }}
                  />
                </Field>
                <Field label="对照步骤">
                  <Select
                    label={`记录 ${r.id} 对照步骤`}
                    value={String(Math.min(r.stepIndex, Math.max(stepCount - 1, 0)))}
                    options={Array.from({ length: Math.max(stepCount, 1) }, (_, i) => ({
                      value: String(i),
                      label: `第 ${i + 1} 步`,
                    }))}
                    onChange={(v) => onChange(r.id, { stepIndex: Number(v) })}
                  />
                </Field>
                <Field label="备注">
                  <input
                    className="input"
                    name={`calib-${r.id}-note`}
                    value={r.note}
                    maxLength={500}
                    aria-label={`记录 ${r.id} 备注`}
                    onChange={(e) => onChange(r.id, { note: e.target.value })}
                  />
                </Field>
              </article>
            );
          })}
        </div>
      )}
      <p className="tiny muted calib-foot">
        误差定义：(估算 − 实测) / 实测。正号表示估算偏高。当前口径为
        <strong>{mode === 'noCrit' ? ' 未暴击 ' : mode === 'crit' ? ' 暴击 ' : ' 期望 '}</strong>
        的单段值；层效果、抗性与时间窗口都会影响结果。
      </p>
    </section>
  );
}