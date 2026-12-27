// The result stage: headline readout, the three damage modes, the zone pipeline
// and the full per-step breakdown table.

import type { CalcMode, CalcResult, GamePlugin, TimelineHitResult, TimelineResult, ZoneResult } from '../engine';
import type { CalcInput } from '../schema/types';
import { Icon, Segmented } from './controls';
import { fmtInt, fmtNum, useAnimatedNumber, ZONE_COLOR_SLOTS } from './lib';
import { CALC_ERROR_NOTICE, UnpublishedEmpty } from './unpublished';

const MODE_LABEL: Record<CalcMode, string> = { noCrit: '未暴击', crit: '暴击', expected: '期望' };

/** Log gauge centred on ×1.0: amplifying zones grow right, attenuating zones grow left. */
function gauge(value: number): number {
  if (!Number.isFinite(value) || value <= 0) return 0;
  const log = Math.log10(value);
  return Math.min(Math.max(50 + (log / 2) * 50, 0), 100);
}

function printZone(zone: ZoneResult, format: 'number' | 'multiplier' | undefined): string {
  return format === 'number' ? fmtInt(zone.value) : `×${fmtNum(zone.value, 4)}`;
}

/** Chip text for a zone whose value includes the harmony modifier with a non-zero effect. */
function zoneChip(plugin: GamePlugin, zone: ZoneResult): string | undefined {
  const spec = plugin.inputs?.harmony;
  if (!spec) return undefined;
  const hit = zone.contributions.find((c) => c.modifierId === spec.modifierId && Math.abs(c.delta) > 1e-12);
  return hit ? spec.copy.zoneChip : undefined;
}

function ZoneCard({
  zone,
  slot,
  format,
  open,
  chip,
  onOpen,
}: {
  zone: ZoneResult;
  slot: number;
  format: 'number' | 'multiplier' | undefined;
  open: boolean;
  /** Short note on the card, e.g. that a plugin-generated modifier feeds this zone. */
  chip?: string;
  onOpen: () => void;
}) {
  const w = gauge(zone.value);
  const from = Math.min(50, w);
  const width = Math.abs(w - 50);
  const top = [...zone.contributions].sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta))[0];
  const parts = zone.parts ?? [];
  const partTop = parts.length > 0 ? [...parts].sort((a, b) => Math.abs(b.value) - Math.abs(a.value))[0] : undefined;
  const hasRealDeltas = zone.contributions.some((c) => Math.abs(c.delta) > 1e-9);
  return (
    <button type="button" className="zone" data-slot={slot % ZONE_COLOR_SLOTS} data-open={open} onClick={onOpen}>
      <span className="zone-head">
        <span className="zone-order">{String(slot + 1).padStart(2, '0')}</span>
        <span className="zone-label">{zone.label}</span>
        <Icon name="chevron" className="zone-go" />
      </span>
      <span className="zone-value">{printZone(zone, format)}</span>
      <svg className="zone-bar" aria-hidden="true">
        <rect className="zone-bar-rail" x="0" y="2" width="100%" height="2" />
        <rect className="zone-bar-fill" x={`${from}%`} y="0" width={`${width}%`} height="6" />
        <rect className="zone-bar-tick" x="50%" y="0" width="1" height="6" />
      </svg>
      <span className="zone-foot">
        {hasRealDeltas ? (
          <>
            <span>{zone.contributions.length} 项</span>
            <span>{top ? `最大 ${fmtNum(top.delta, 3)}` : '—'}</span>
          </>
        ) : (
          <>
            <span>{parts.length} 段构成</span>
            <span>{partTop ? `峰值 ${fmtNum(partTop.value, 1)}` : '—'}</span>
          </>
        )}
      </span>
      {chip !== undefined && (
        <span className="chip zone-chip" data-tone="info">
          {chip}
        </span>
      )}
    </button>
  );
}

export function ResultStage({
  plugin,
  input,
  result,
  mode,
  onMode,
  focus,
  openZone,
  onOpenZone,
  unpublished = false,
  unpublishedMessage,
  calcError = false,
  timelineActive = false,
  timelineResult,
  timelineLocalInvalid = false,
  hasDisabledTimeline = false,
  onOpenHitZone,
}: {
  plugin: GamePlugin;
  input: CalcInput;
  result: CalcResult;
  mode: CalcMode;
  onMode: (m: CalcMode) => void;
  focus: number;
  openZone: string | null;
  onOpenZone: (key: string | null) => void;
  unpublished?: boolean;
  unpublishedMessage?: string;
  calcError?: boolean;
  timelineActive?: boolean;
  timelineResult?: TimelineResult;
  timelineLocalInvalid?: boolean;
  hasDisabledTimeline?: boolean;
  onOpenHitZone?: (hit: TimelineHitResult, zoneKey: string, triggerEl: HTMLElement | null) => void;
}) {
  const staticTotal = mode === 'noCrit' ? result.totalNoCrit : mode === 'crit' ? result.totalCrit : result.totalExpected;
  const tlOk = timelineActive && Boolean(timelineResult?.ok) && !timelineLocalInvalid && timelineResult?.total !== null;
  const total = timelineActive ? (tlOk && timelineResult?.total ? timelineResult.total[mode] : 0) : staticTotal;
  const animated = useAnimatedNumber(
    unpublished || calcError || (timelineActive ? !tlOk : !result.ok) ? 0 : total,
  );
  const tlHits = timelineActive && tlOk && timelineResult
    ? timelineResult.actions.flatMap((a) => a.hits).sort((a, b) => a.hitAtMs - b.hitAtMs)
    : [];
  const step = result.steps[focus];
  const zones = step?.zonesByMode[mode] ?? [];
  // Columns are the union of every step's chain: a rotation may mix mechanisms.
  const colMap = new Map<string, { key: string; label: string; order: number; format?: 'number' | 'multiplier' }>();
  for (const s of result.steps) {
    for (const z of s.zonesByMode[mode]) {
      if (!colMap.has(z.key)) colMap.set(z.key, { key: z.key, label: z.label, order: z.order, format: z.format });
    }
  }
  const columns = [...colMap.values()].sort((a, b) => a.order - b.order);
  // A step whose base zone raised the unverified-base warning is marked （未核实）.
  const hasF30Warning = (warnings: readonly string[]): boolean =>
    warnings.some((w) => w.startsWith('F30:') || w.startsWith('F30 '));
  const unverifiedSteps = timelineActive
    ? tlOk
      ? [...new Set(tlHits.filter((h) => hasF30Warning(h.step.warnings)).map((h) => h.stepIndex))].sort((a, b) => a - b)
      : []
    : result.ok
      ? result.steps.filter((s) => hasF30Warning(s.warnings)).map((s) => s.stepIndex)
      : [];
  const displayWarnings = timelineActive
    ? tlOk
      ? [...new Set(tlHits.flatMap((h) => h.step.warnings))]
      : []
    : result.warnings;
  const effectUnverified = unverifiedSteps.filter((i) => input.rotation.steps[i]?.action.effectId !== undefined);
  const otherUnverified = unverifiedSteps.filter((i) => input.rotation.steps[i]?.action.effectId === undefined);
  const stepList = (xs: number[]) => xs.map((i) => i + 1).join('、');
  const effectErrorSteps = result.ok
    ? []
    : [
        ...new Set(
          result.issues
            .filter((i) => i.level === 'error' && (i.code === 'base.stacks-missing' || i.code === 'base.level-missing' || i.code === 'effect.unknown'))
            .map((i) => /第 (\d+) 步/.exec(i.message)?.[1])
            .filter((n): n is string => n !== undefined)
            .filter((n) => input.rotation.steps[Number(n) - 1]?.action.effectId !== undefined),
        ),
      ];

  if (unpublished) {
    return (
      <section className="stage reveal reveal-1" id="result" aria-labelledby="result-title">
        <span className="stage-scan" aria-hidden="true" />
        <span className="readout-label" id="result-title">整轮总计</span>
        <UnpublishedEmpty message={unpublishedMessage} />
      </section>
    );
  }

  if (calcError) {
    return (
      <section className="stage reveal reveal-1" id="result" aria-labelledby="result-title">
        <span className="stage-scan" aria-hidden="true" />
        <span className="readout-label" id="result-title">整轮总计</span>
        <p className="notice" data-tone="bad" role="alert">{CALC_ERROR_NOTICE}</p>
      </section>
    );
  }

  return (
    <section className="stage reveal reveal-1" id="result" aria-labelledby="result-title">
      <span className="stage-scan" aria-hidden="true" />
      <div className="stage-mode">
        <Segmented
          label="伤害口径"
          value={mode}
          options={[
            { value: 'noCrit', label: '未暴击' },
            { value: 'crit', label: '暴击' },
            { value: 'expected', label: '期望' },
          ]}
          onChange={onMode}
        />
        {step?.mechanism && step.mechanism !== 'direct' && (
          <span className="chip" data-tone="violet">
            {plugin.mechanismLabels?.[step.mechanism] ?? step.mechanism}
          </span>
        )}
        {step && !step.zones.some((z) => z.key === (plugin.critZoneKey ?? 'crit')) && (
          <span className="chip" data-tone="warn">本步不含暴击区，三列数值相同</span>
        )}
      </div>
      {result.ok &&
        (plugin.inputs?.resultMechanismNotes ?? [])
          .filter((n) => result.steps.some((s) => s.mechanism === n.mechanism))
          .map((n) => (
            <p key={n.mechanism} className="notice" data-tone="warn" role="status">
              {n.text}
            </p>
          ))}
      <div className="stage-grid">
        <div>
          <span className="readout-label" id="result-title">
            {timelineActive
              ? `时间轴总伤 · ${MODE_LABEL[mode]}`
              : hasDisabledTimeline
                ? `静态快照 · 整轮总计 · ${MODE_LABEL[mode]}`
                : `整轮总计 · ${MODE_LABEL[mode]}`}
            {unverifiedSteps.length > 0 && (
              <span className="unverified-mark" title="本轮至少有一步使用了未核实的基础数值，因此总计也标为未核实。">
                （未核实）
              </span>
            )}
          </span>
          <p className="readout" data-mode={mode}>
            {timelineActive ? (tlOk ? fmtInt(animated) : '—') : result.ok ? fmtInt(animated) : '—'}
          </p>
          <p className="readout-sub">
            {timelineActive ? (
              tlOk && timelineResult?.dps ? (
                <>
                  周期时长 <span className="num">{timelineResult.durationMs} 毫秒</span> · 每秒伤害{' '}
                  <span className="num">{fmtNum(timelineResult.dps[mode], 1)}</span> · 静态快照（对照）{' '}
                  <span className="num">{result.ok ? fmtInt(staticTotal) : '—'}</span>
                </>
              ) : (
                '输入未满足校验条件，因此不给出数字。'
              )
            ) : result.ok ? (
              <>
                {input.rotation.steps.length} 步 · 第 {focus + 1} 步单段{' '}
                <span className="num">{step ? fmtInt(step.single[mode]) : '—'}</span>
                {step && step.count !== 1 && (
                  <>
                    {' '}· 该步合计 <span className="num">{fmtInt(step[mode])}</span>
                  </>
                )}
                {step && unverifiedSteps.includes(step.stepIndex) && (
                  <span
                    className="unverified-mark"
                    title={
                      input.rotation.steps[step.stepIndex]?.action.effectId !== undefined
                        ? '未核实：该效应的基础值来自社区整理的二手资料，仍是草稿，仅收录 90 级数值。更换层数不会改变这一状态，计算结果只是估计。'
                        : '未核实：本步基础数值的来源尚未核实，计算结果只是估计。'
                    }
                  >
                    {' '}· 本步伤害（未核实）
                  </span>
                )}
              </>
            ) : (
              <>
                输入未满足校验条件，因此不给出数字。
                {effectErrorSteps.length > 0 && (
                  <> 请修正第 {effectErrorSteps.join('、')} 步的效应层数或角色等级后重新计算。</>
                )}
              </>
            )}
          </p>
          {input.teammates.length > 0 && (
            <p className="readout-sub">
              总计仅含主角色动作伤害；队友只贡献面板与常驻 BUFF，不计算其动作伤害。
            </p>
          )}
        </div>
        <div className="triple">
          {(['noCrit', 'crit', 'expected'] as CalcMode[]).map((m) => (
            <div className="triple-row" key={m} data-active={m === mode} role="group" aria-label={`${MODE_LABEL[m]}总计`}>
              <span>{MODE_LABEL[m]}</span>
              <span className="triple-value">
                {timelineActive
                  ? tlOk && timelineResult?.total
                    ? fmtInt(timelineResult.total[m])
                    : '—'
                  : result.ok
                    ? fmtInt(m === 'noCrit' ? result.totalNoCrit : m === 'crit' ? result.totalCrit : result.totalExpected)
                    : '—'}
              </span>
            </div>
          ))}
        </div>
      </div>

      {unverifiedSteps.length > 0 && (
        <p className="notice" data-tone="warn" role="note">
          {effectUnverified.length > 0
            ? `本轮含未核实的二手效应数据（第 ${stepList(effectUnverified)} 步）。这些步骤的基础值来自社区资料，估算结果仅供参考。`
            : `本轮含未核实的基础数值（第 ${stepList(otherUnverified)} 步），估算结果仅供参考。`}
          {effectUnverified.length > 0 && otherUnverified.length > 0 && `第 ${stepList(otherUnverified)} 步的基础数值也未核实。`}
        </p>
      )}

      {timelineActive && tlOk && tlHits.length > 0 && (
        <div className="table-wrap stage-table">
          <table aria-label="时间轴按时间排序命中明细">
            <thead>
              <tr>
                <th scope="col" className="num">时刻（毫秒）</th>
                <th scope="col">动作 / 命中</th>
                <th scope="col" className="num">步骤</th>
                <th scope="col" className="num">伤害</th>
                <th scope="col">乘区</th>
              </tr>
            </thead>
            <tbody>
              {tlHits.map((h) => (
                <tr key={`${h.actionId}-${h.hitId}`}>
                  <td className="num">{h.hitAtMs}</td>
                  <td>{h.actionId}{h.hitLabel ? ` · ${h.hitLabel}` : ` · ${h.hitId}`}</td>
                  <td className="num">{String(h.stepIndex + 1).padStart(2, '0')}</td>
                  <td className="num">
                    {fmtInt(h.damage[mode])}
                    {hasF30Warning(h.step.warnings) && <span className="unverified-mark">（未核实）</span>}
                  </td>
                  <td>
                    {onOpenHitZone && h.step.zonesByMode[mode][0] ? (
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm"
                        onClick={(e) => onOpenHitZone(h, h.step.zonesByMode[mode][0]!.key, e.currentTarget)}
                      >
                        查看乘区
                      </button>
                    ) : (
                      '—'
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {!timelineActive && result.ok && zones.length > 0 && (
        <div className="pipeline" role="group" aria-label="乘区管线">
          {zones.map((z, i) => (
            <ZoneCard
              key={z.key}
              zone={z}
              slot={i}
              format={z.format}
              open={openZone === z.key}
              chip={zoneChip(plugin, z)}
              onOpen={() => onOpenZone(openZone === z.key ? null : z.key)}
            />
          ))}
        </div>
      )}

      {!timelineActive && result.ok && (
        <div className="table-wrap stage-table">
          <table aria-label="乘区明细">
            <thead>
              <tr>
                <th>步骤</th>
                <th className="num">次数</th>
                {columns.map((z) => (
                  <th className="num" key={z.key}>{z.label}</th>
                ))}
                <th className="num">单段</th>
                <th className="num">合计</th>
              </tr>
            </thead>
            <tbody>
              {result.steps.map((s) => (
                <tr key={s.stepIndex} data-focus={s.stepIndex === focus}>
                  <td className="num">{String(s.stepIndex + 1).padStart(2, '0')}</td>
                  <td className="num">{s.count}</td>
                  {columns.map((c) => {
                    const z = s.zonesByMode[mode].find((x) => x.key === c.key);
                    return (
                      <td className="num" key={c.key}>
                        {z === undefined ? '—' : c.format === 'number' ? fmtInt(z.value) : fmtNum(z.value, 3)}
                      </td>
                    );
                  })}
                  <td className="num">{fmtInt(s.single[mode])}</td>
                  <td className="num">{fmtInt(s[mode])}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {!timelineActive && result.issues.length > 0 && (
        <ul className="warnlist" aria-label="警告">
          {result.issues.map((i, n) => {
            const target = plugin.inputs?.issueTargets?.[i.code];
            const text = (
              <>
                <span className="num">{i.code}</span> · {i.message}
              </>
            );
            return (
              <li key={`${i.code}-${n}`} data-level={i.level}>
                {target === undefined ? (
                  text
                ) : (
                  <button type="button" className="warn-jump" onClick={() => document.getElementById(target)?.focus()}>
                    {text}
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {displayWarnings.length > 0 && (
        <ul className="warnlist" aria-label="计算警告">
          {displayWarnings.map((w) => (
            <li key={w}>{w}</li>
          ))}
        </ul>
      )}
    </section>
  );
}