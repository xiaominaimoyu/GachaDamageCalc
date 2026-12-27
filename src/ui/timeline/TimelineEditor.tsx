// Main timeline editor section mounted in the center column right after
// RotationEditor. Implements single-switch mode control, draft preservation,
// unit switching, cycle settings, tracks, action/buff editors, F52-F56
// policies, invalid-reference management, and static-copy export.

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type {
  CalcMode,
  CalcResult,
  GamePlugin,
  TimelineHitResult,
  TimelineResult,
} from '../../engine';
import { withoutTimeline } from '../../engine/timelineProject';
import { exportBuildChecked } from '../../schema/safeImport';
import type { TimelineSpec } from '../../schema/timeline';
import type { CalcInput, GameData, Id, Modifier } from '../../schema/types';
import { downloadText, fmtInt, fmtNum } from '../lib';
import { TimeField } from './TimeField';
import { TimelineDeleteDialog } from './TimelineDeleteDialog';
import { TimelineActionsForm, TimelineBuffsForm } from './TimelineForms';
import { TimelinePoliciesPanel } from './TimelinePoliciesPanel';
import { TimelineTrackView } from './TimelineTrackView';
import {
  buildTimelineTableRows,
  buildTimelineTracks,
  characterName,
  collectInvalidRefs,
  deleteActionCascade,
  deleteActionKeepRefs,
  deleteHitCascade,
  deleteHitKeepRefs,
  deleteTrackCascade,
  deleteTrackKeepRefs,
  findActionDependencies,
  findHitDependencies,
  findTrackDependencies,
  formatTimeWithUnit,
  parseTimeInput,
  timelineIssueTone,
  type TimelineDependency,
  type TimelineUnit,
} from './model';

const MODE_LABEL: Record<CalcMode, string> = { noCrit: '未暴击', crit: '暴击', expected: '期望' };

export interface TimelineModeSwitchProps {
  checked: boolean;
  draft: boolean;
  hasTimeline: boolean;
  onChange: (checked: boolean) => void;
}

interface PendingDelete {
  kind: 'action' | 'hit' | 'track';
  targetId: Id;
  hitId?: Id;
  targetLabel: string;
  dependencies: TimelineDependency[];
  triggerEl: HTMLElement | null;
}

export interface TimelineDraftState {
  open: boolean;
  durationRaw: string;
  initialActiveId: string;
  error?: string;
}

export function TimelineEditor({
  plugin,
  data,
  input,
  mode,
  staticResult,
  timelineResult,
  modifiers,
  onEdit,
  onPolicyChange,
  onOpenHitZone,
  onLocalInvalidChange,
  onToast,
}: {
  plugin: GamePlugin;
  data: GameData;
  input: CalcInput;
  mode: CalcMode;
  staticResult: CalcResult;
  timelineResult: TimelineResult | undefined;
  modifiers: Map<string, Modifier>;
  onEdit: (tag: string, produce: (i: CalcInput) => CalcInput) => void;
  onPolicyChange: (key: string, value: string) => void;
  onOpenHitZone: (hit: TimelineHitResult, zoneKey: string, triggerEl: HTMLElement | null) => void;
  onLocalInvalidChange: (hasInvalid: boolean) => void;
  onToast: (message: string, tone?: 'info' | 'ok' | 'bad') => void;
}) {
  const timeline = input.timeline;
  const hasTimeline = timeline !== undefined;
  const isEnabled = timeline?.enabled === true;

  const [unit, setUnit] = useState<TimelineUnit>('ms');
  const [draft, setDraft] = useState<TimelineDraftState | null>(null);
  const [localErrors, setLocalErrors] = useState<Record<string, string>>({});
  const [expandedActionId, setExpandedActionId] = useState<string | null>(null);
  const [expandedBuffId, setExpandedBuffId] = useState<string | null>(null);
  const [pendingDelete, setPendingDelete] = useState<PendingDelete | null>(null);
  const [liveMessage, setLiveMessage] = useState('');

  const switchRef = useRef<HTMLButtonElement>(null);
  const draftDurationRef = useRef<HTMLInputElement>(null);

  const announce = useCallback((msg: string) => {
    setLiveMessage('');
    window.requestAnimationFrame(() => setLiveMessage(msg));
  }, []);


  // Warn before page unload when an uncommitted draft or local invalid input exists.
  const hasUncommittedDraft = Boolean(draft && (draft.open || draft.durationRaw.trim() !== ''));
  const hasLocalErrors = Object.keys(localErrors).length > 0;
  useEffect(() => {
    if (!hasUncommittedDraft && !hasLocalErrors) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [hasUncommittedDraft, hasLocalErrors]);

  const handleFieldInvalid = useCallback(
    (fieldId: string, error: string | undefined) => {
      setLocalErrors((prev) => {
        const next = { ...prev };
        if (error === undefined) {
          if (!(fieldId in next)) return prev;
          delete next[fieldId];
        } else {
          if (next[fieldId] === error) return prev;
          next[fieldId] = error;
        }
        onLocalInvalidChange(Object.keys(next).length > 0);
        return next;
      });
    },
    [onLocalInvalidChange],
  );

  const hasLocalInvalid = Object.keys(localErrors).length > 0;
  const switchChecked = hasTimeline ? isEnabled : Boolean(draft?.open);
  const isDraftOpen = !hasTimeline && Boolean(draft?.open);

  const invalidRefs = useMemo(
    () => (timeline ? collectInvalidRefs(timeline, input) : []),
    [timeline, input],
  );

  // Announce merged invalid-ref count when an imported/loaded build opens with invalid refs.
  const prevInvalidCountRef = useRef(0);
  useEffect(() => {
    if (isEnabled && invalidRefs.length > 0 && invalidRefs.length !== prevInvalidCountRef.current) {
      announce(`当前时间轴共有 ${invalidRefs.length} 处失效引用，请逐项重新选择或删除。`);
    }
    prevInvalidCountRef.current = isEnabled ? invalidRefs.length : 0;
  }, [isEnabled, invalidRefs.length, announce]);

  const tracks = useMemo(
    () =>
      timeline ? buildTimelineTracks(timeline, timelineResult, data, input, plugin) : [],
    [timeline, timelineResult, data, input, plugin],
  );

  const tableRows = useMemo(
    () => buildTimelineTableRows(tracks, invalidRefs),
    [tracks, invalidRefs],
  );

  const updateTimeline = useCallback(
    (tag: string, fn: (tl: TimelineSpec) => TimelineSpec) => {
      onEdit(tag, (i) => {
        if (!i.timeline) return i;
        return { ...i, timeline: fn(i.timeline) };
      });
    },
    [onEdit],
  );

  const toggleSwitch = (nextChecked: boolean) => {
    if (!hasTimeline) {
      if (nextChecked) {
        setDraft((prev) => ({
          open: true,
          durationRaw: prev?.durationRaw ?? '',
          initialActiveId: prev?.initialActiveId ?? '',
          error: undefined,
        }));
        announce('已打开创建时间轴草稿表单，当前仍显示静态快照结果。');
        window.requestAnimationFrame(() => {
          draftDurationRef.current?.focus();
        });
      } else {
        // Keep draft in page state so toggling back on restores it.
        setDraft((prev) => (prev ? { ...prev, open: false } : null));
        announce('已关闭时间轴草稿，草稿内容已保留在当前页面，当前为静态快照。');
      }
      return;
    }

    if (nextChecked) {
      onEdit('timeline.enable', (i) =>
        i.timeline ? { ...i, timeline: { ...i.timeline, enabled: true } } : i,
      );
      announce('已开启时间轴模式。');
    } else {
      // Discard local invalid inputs when turning off timeline; keep last valid timeline.
      setLocalErrors({});
      onLocalInvalidChange(false);
      onEdit('timeline.disable', (i) =>
        i.timeline ? { ...i, timeline: { ...i.timeline, enabled: false } } : i,
      );
      announce('已切换回静态快照，时间轴内容已保留。');
    }
  };

  const cancelDraft = () => {
    setDraft(null);
    announce('已取消创建时间轴并丢弃草稿。');
    window.requestAnimationFrame(() => {
      switchRef.current?.focus();
    });
  };

  const commitDraft = () => {
    if (!draft) return;
    const parsed = parseTimeInput(draft.durationRaw, unit);
    if (!parsed.ok) {
      setDraft({ ...draft, error: parsed.code === 'required' ? '请填写周期时长。' : parsed.message });
      draftDurationRef.current?.focus();
      return;
    }
    if (parsed.ms <= 0) {
      setDraft({ ...draft, error: '周期时长必须大于 0。' });
      draftDurationRef.current?.focus();
      return;
    }
    const spec: TimelineSpec = {
      version: 1,
      enabled: true,
      durationMs: parsed.ms,
      ...(draft.initialActiveId ? { initialActiveId: draft.initialActiveId } : {}),
      actions: [],
      buffs: [],
    };
    setDraft(null);
    onEdit('timeline.create', (i) => ({ ...i, timeline: spec }));
    announce('已创建并启用时间轴。');
  };

  const handleUnitChange = (nextUnit: TimelineUnit) => {
    if (nextUnit === unit) return;
    if (hasLocalInvalid) {
      announce('请先修正无效的输入，再切换显示单位。');
      return;
    }
    setUnit(nextUnit);
    announce(`显示单位已切换为${nextUnit === 'ms' ? '毫秒' : '秒'}。`);
  };

  const locateElement = useCallback((elementId: string) => {
    // Expand owning action or buff card first if needed.
    const actMatch = /^tl-action-([^-]+(?:-[^-]+)*?)(?:-(?:step|track|start|end|hit).*)?$/.exec(elementId);
    if (actMatch && timeline) {
      const hitAct = timeline.actions.find((a) => elementId === `tl-action-${a.id}` || elementId.startsWith(`tl-action-${a.id}-`));
      if (hitAct) setExpandedActionId(hitAct.id);
    }
    const buffMatch = timeline?.buffs.find((b) => elementId === `tl-buff-${b.id}` || elementId.startsWith(`tl-buff-${b.id}-`));
    if (buffMatch) setExpandedBuffId(buffMatch.id);

    window.requestAnimationFrame(() => {
      const el = document.getElementById(elementId);
      if (!el) return;
      el.scrollIntoView?.({ block: 'nearest' });
      const focusable = el.matches('input,select,button,textarea')
        ? el
        : el.querySelector<HTMLElement>('input,select,button,textarea');
      focusable?.focus();
    });
  }, [timeline]);

  const requestDeleteAction = (actionId: Id, triggerEl: HTMLElement | null) => {
    if (!timeline) return;
    const deps = findActionDependencies(timeline, actionId);
    if (deps.length === 0) {
      updateTimeline('timeline.action.delete', (tl) => deleteActionKeepRefs(tl, actionId));
      announce(`已删除动作 ${actionId}。`);
      return;
    }
    setPendingDelete({
      kind: 'action',
      targetId: actionId,
      targetLabel: `动作 ${actionId}`,
      dependencies: deps,
      triggerEl,
    });
  };

  const requestDeleteHit = (actionId: Id, hitId: Id, triggerEl: HTMLElement | null) => {
    if (!timeline) return;
    const deps = findHitDependencies(timeline, actionId, hitId);
    if (deps.length === 0) {
      updateTimeline('timeline.hit.delete', (tl) => deleteHitKeepRefs(tl, actionId, hitId));
      announce(`已删除命中 ${hitId}。`);
      return;
    }
    setPendingDelete({
      kind: 'hit',
      targetId: actionId,
      hitId,
      targetLabel: `动作 ${actionId} 的命中 ${hitId}`,
      dependencies: deps,
      triggerEl,
    });
  };

  const requestDeleteBuff = (buffId: Id, triggerEl: HTMLElement | null) => {
    if (!timeline) return;
    const buff = timeline.buffs.find((b) => b.id === buffId);
    if (!buff) return;
    const deps = buff.target.kind === 'track' ? findTrackDependencies(timeline, buffId) : [];
    if (deps.length === 0) {
      updateTimeline('timeline.buff.delete', (tl) => ({
        ...tl,
        buffs: tl.buffs.filter((b) => b.id !== buffId),
      }));
      announce(`已删除 Buff「${buff.label}」。`);
      return;
    }
    setPendingDelete({
      kind: 'track',
      targetId: buffId,
      targetLabel: `层数轨道「${buff.label}」`,
      dependencies: deps,
      triggerEl,
    });
  };

  const confirmPendingDelete = (choice: 'keep-mark' | 'cascade') => {
    if (!pendingDelete) return;
    const pd = pendingDelete;
    let nextFocusCardId: string | null = null;
    if (timeline) {
      if (pd.kind === 'action') {
        const idx = timeline.actions.findIndex((a) => a.id === pd.targetId);
        const sibling = timeline.actions[idx + 1] ?? timeline.actions[idx - 1];
        if (sibling) nextFocusCardId = `tl-action-${sibling.id}`;
      } else if (pd.kind === 'hit') {
        nextFocusCardId = `tl-action-${pd.targetId}`;
      } else if (pd.kind === 'track') {
        const idx = timeline.buffs.findIndex((b) => b.id === pd.targetId);
        const sibling = timeline.buffs[idx + 1] ?? timeline.buffs[idx - 1];
        if (sibling) nextFocusCardId = `tl-buff-${sibling.id}`;
      }
    }
    setPendingDelete(null);
    if (pd.kind === 'action') {
      updateTimeline('timeline.action.delete', (tl) =>
        choice === 'cascade'
          ? deleteActionCascade(tl, pd.targetId)
          : deleteActionKeepRefs(tl, pd.targetId),
      );
    } else if (pd.kind === 'hit' && pd.hitId) {
      updateTimeline('timeline.hit.delete', (tl) =>
        choice === 'cascade'
          ? deleteHitCascade(tl, pd.targetId, pd.hitId!)
          : deleteHitKeepRefs(tl, pd.targetId, pd.hitId!),
      );
    } else if (pd.kind === 'track') {
      updateTimeline('timeline.track.delete', (tl) =>
        choice === 'cascade'
          ? deleteTrackCascade(tl, pd.targetId)
          : deleteTrackKeepRefs(tl, pd.targetId),
      );
    }
    announce(
      choice === 'cascade'
        ? `已同时删除「${pd.targetLabel}」及 ${pd.dependencies.length} 个相关条目。`
        : `已删除「${pd.targetLabel}」，相关条目已标记引用已失效。`,
    );
    window.requestAnimationFrame(() => {
      const target =
        (nextFocusCardId
          ? document.getElementById(nextFocusCardId)?.querySelector<HTMLElement>('button')
          : null) ??
        document.getElementById('timeline')?.querySelector<HTMLElement>('.tl-subpanel-head button') ??
        switchRef.current;
      target?.focus();
    });
  };

  const cancelPendingDelete = () => {
    const el = pendingDelete?.triggerEl ?? null;
    setPendingDelete(null);
    window.requestAnimationFrame(() => el?.focus());
  };

  const exportStaticCopy = () => {
    const copy = withoutTimeline(input);
    const checked = exportBuildChecked(copy);
    if (!checked.ok) {
      const msg = '当前构筑超过 256 KiB，未导出。';
      announce(msg);
      onToast(msg, 'bad');
      return;
    }
    downloadText(`build-${input.gameId}-static-copy.json`, checked.text);
    onToast('已导出静态副本，当前构筑不变。', 'ok');
  };

  const deleteTimeline = () => {
    setLocalErrors({});
    onLocalInvalidChange(false);
    setDraft(null);
    onEdit('timeline.delete', (i) => withoutTimeline(i));
    announce('已删除时间轴，回到静态快照。');
  };

  const partyIds = [input.main.characterId, ...input.teammates.map((t) => t.characterId)];
  const staticTotal =
    mode === 'noCrit'
      ? staticResult.totalNoCrit
      : mode === 'crit'
        ? staticResult.totalCrit
        : staticResult.totalExpected;

  const issues = useMemo(() => {
    if (!timelineResult) return [];
    // Errors first, then warnings
    return [...timelineResult.issues].sort((a, b) =>
      a.level === b.level ? 0 : a.level === 'error' ? -1 : 1,
    );
  }, [timelineResult]);

  const hasUnresolvedError = issues.some((i) => i.code === 'timeline.unresolved');
  const showNumbers = isEnabled && Boolean(timelineResult?.ok) && !hasLocalInvalid;
  const modeStatusText = isDraftOpen
    ? '草稿 · 当前仍为静态快照'
    : isEnabled
      ? '时间轴'
      : '静态快照';

  return (
    <section className="panel tl-panel" id="timeline" aria-labelledby="tl-section-title">
      {/* Pre-mounted polite live region for announcements */}
      <div className="sr-only" role="status" aria-live="polite" aria-atomic="true">
        {liveMessage}
      </div>

      <header className="panel-head tl-head">
        <span className="panel-index">03B</span>
        <h2 className="panel-title" id="tl-section-title">
          时间轴
        </h2>
        <span className="spacer" />
        <div className="tl-switch-wrap">
          <button
            ref={switchRef}
            type="button"
            role="switch"
            aria-checked={switchChecked}
            className="tl-switch"
            onClick={() => toggleSwitch(!switchChecked)}
          >
            <span className="tl-switch-track" aria-hidden="true">
              <span className="tl-switch-thumb" />
            </span>
            <span>启用时间轴</span>
          </button>
          <span className="chip" data-tone={isEnabled ? 'cyan' : undefined}>
            {modeStatusText}
          </span>
        </div>
      </header>

      <p className="tl-help">
        开启后按你编排的动作时间和 Buff 时间计算单个周期。关闭时与既有静态快照结果完全一致。
      </p>

      {/* Closed state status */}
      {!isEnabled && !isDraftOpen && (
        <div className="tl-closed-notes">
          <p className="tl-help">
            {hasTimeline
              ? '当前：静态快照。已保存的时间轴内容会保留，重新开启后可继续编辑。'
              : '当前：静态快照。'}
          </p>
          {hasTimeline && invalidRefs.length > 0 && (
            <p className="notice" data-tone="info">
              说明：已保存的时间轴含 {invalidRefs.length} 处失效引用，但当前处于静态快照模式，静态计算不受影响。
            </p>
          )}
        </div>
      )}

      {/* First-time creation draft form */}
      {isDraftOpen && draft && (
        <div className="tl-draft-box" aria-label="创建时间轴表单">
          <p className="notice" data-tone="info">
            说明：请填写本周期时长，再为需要计算的动作填写时间。完成前，这些内容只是草稿，当前仍显示静态快照结果。
          </p>
          <p className="tl-help">
            可以只填写周期时长，稍后再添加动作和 Buff。「取消」会丢弃这份草稿。
          </p>
          <div className="tl-form-grid">
            <div className="tl-field">
              <label htmlFor="tl-draft-duration" className="tl-label">
                周期时长（{unit === 'ms' ? '毫秒' : '秒'}）*
              </label>
              <input
                ref={draftDurationRef}
                id="tl-draft-duration"
                type="text"
                inputMode={unit === 's' ? 'decimal' : 'numeric'}
                className="tl-input num"
                value={draft.durationRaw}
                aria-required="true"
                aria-invalid={draft.error ? 'true' : undefined}
                aria-describedby={draft.error ? 'tl-draft-duration-err' : 'tl-draft-duration-help'}
                onChange={(e) => setDraft({ ...draft, durationRaw: e.target.value, error: undefined })}
              />
              <p id="tl-draft-duration-help" className="tl-help">
                {unit === 'ms'
                  ? '单位：毫秒。请输入整数，例如 25000。'
                  : '单位：秒。最多三位小数，例如 25 或 25.5。'}
              </p>
              {draft.error && (
                <p id="tl-draft-duration-err" className="tl-error">
                  错误：{draft.error}
                </p>
              )}
            </div>

            <div className="tl-field">
              <label htmlFor="tl-draft-initial" className="tl-label">
                初始在场角色
              </label>
              <select
                id="tl-draft-initial"
                className="tl-select"
                value={draft.initialActiveId}
                onChange={(e) => setDraft({ ...draft, initialActiveId: e.target.value })}
              >
                <option value="">主角色（默认）</option>
                {partyIds.map((cid) => (
                  <option key={cid} value={cid}>
                    {characterName(data, cid)}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="tl-btn-row">
            <button type="button" className="btn btn-primary" onClick={commitDraft}>
              创建并启用
            </button>
            <button type="button" className="btn btn-ghost" onClick={cancelDraft}>
              取消
            </button>
          </div>
        </div>
      )}

      {/* Active timeline editor */}
      {isEnabled && timeline && (
        <div className="tl-body">
          <p className="notice" data-tone="info">
            说明：当前：时间轴。按你编排的时间计算单个周期。估算，未经实测对照。
          </p>

          {/* Display unit selector */}
          <div className="tl-unit-bar">
            <span id="tl-unit-label" className="tl-label">
              显示单位
            </span>
            <div className="tl-btn-row" role="group" aria-labelledby="tl-unit-label">
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                aria-pressed={unit === 'ms'}
                aria-disabled={hasLocalInvalid || undefined}
                aria-describedby={hasLocalInvalid ? 'tl-unit-blocked-msg' : undefined}
                onClick={() => handleUnitChange('ms')}
              >
                毫秒（ms）
              </button>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                aria-pressed={unit === 's'}
                aria-disabled={hasLocalInvalid || undefined}
                aria-describedby={hasLocalInvalid ? 'tl-unit-blocked-msg' : undefined}
                onClick={() => handleUnitChange('s')}
              >
                秒（s）
              </button>
            </div>
            {hasLocalInvalid && (
              <span id="tl-unit-blocked-msg" className="tl-error">
                请先修正无效的输入，再切换显示单位。
              </span>
            )}
          </div>

          {/* Summary strip */}
          <div className="tl-summary" aria-label="时间轴汇总">
            <div className="tl-stat">
              <span className="tl-stat-label">时间轴总伤 · {MODE_LABEL[mode]}</span>
              <strong className="num tl-stat-val">
                {showNumbers && timelineResult?.total ? fmtInt(timelineResult.total[mode]) : '—'}
              </strong>
              <span
                className="chip"
                data-tone={(timelineResult?.unverified.length ?? 0) > 0 ? 'warn' : undefined}
              >
                {(timelineResult?.unverified.length ?? 0) > 0
                  ? '含未核实的时间规则'
                  : '未使用未核实的时间规则'}
              </span>
            </div>
            <div className="tl-stat">
              <span className="tl-stat-label">周期时长</span>
              <strong className="num tl-stat-val">
                {formatTimeWithUnit(timeline.durationMs, unit)}
              </strong>
            </div>
            <div className="tl-stat">
              <span className="tl-stat-label">每秒伤害</span>
              <strong className="num tl-stat-val">
                {showNumbers && timelineResult?.dps ? fmtNum(timelineResult.dps[mode], 1) : '—'}
              </strong>
            </div>
            <div className="tl-stat">
              <span className="tl-stat-label">期望总伤 / 期望每秒伤害</span>
              <strong className="num tl-stat-val">
                {showNumbers && timelineResult?.total && timelineResult?.dps
                  ? `${fmtInt(timelineResult.total.expected)} / ${fmtNum(timelineResult.dps.expected, 1)}`
                  : '—'}
              </strong>
            </div>
            <div className="tl-stat">
              <span className="tl-stat-label">静态快照（对照）</span>
              <strong className="num tl-stat-val">
                {staticResult.ok ? fmtInt(staticTotal) : '—'}
              </strong>
            </div>
          </div>

          {/* Local invalid or calculation failure notice */}
          {hasLocalInvalid && (
            <p className="notice" data-tone="bad">
              错误：有输入无效，时间轴结果暂不显示。请修正标出的输入，或关闭时间轴回到静态模式。
            </p>
          )}
          {!hasLocalInvalid && timelineResult && !timelineResult.ok && (
            <p className="notice" data-tone="bad">
              错误：输入未满足校验条件，因此不给出数字。请修正下方问题后重新计算。
            </p>
          )}

          {/* Issues list (errors first, then warnings) */}
          {(issues.length > 0 || invalidRefs.length > 0) && (
            <section className="tl-issues" aria-label="时间轴问题列表">
              <h3 className="tl-subtitle">
                问题列表（{issues.length}）
              </h3>
              <ul className="tl-issue-list">
                {invalidRefs.map((inv) => (
                  <li key={inv.id} className="tl-issue-row" data-tone="bad">
                    <span className="chip" data-tone="bad">
                      错误
                    </span>
                    <span>
                      {inv.ownerLabel} · {inv.fieldLabel}：{inv.reason}
                    </span>
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      onClick={() => locateElement(inv.targetElementId)}
                    >
                      定位到字段
                    </button>
                  </li>
                ))}
                {issues.map((iss, idx) => {
                  const tone = timelineIssueTone(iss);
                  const toneLabel = tone === 'bad' ? '错误' : tone === 'info' ? '说明' : '注意';
                  return (
                    <li key={`${iss.code}-${idx}`} className="tl-issue-row" data-tone={tone}>
                      <span className="chip" data-tone={tone}>
                        {toneLabel}
                      </span>
                      <span>
                        [{iss.code}] {iss.message}
                      </span>
                    </li>
                  );
                })}
              </ul>
            </section>
          )}

          {/* Cycle settings */}
          <fieldset className="tl-fieldset">
            <legend className="tl-legend">周期设置</legend>
            <div className="tl-form-grid">
              <TimeField
                id="tl-cycle-duration"
                label="周期时长"
                ownerLabel="时间轴"
                value={timeline.durationMs}
                unit={unit}
                required
                validateMs={(ms) => (ms <= 0 ? '周期时长必须大于 0。' : undefined)}
                help="本周期从 0 开始。每个周期都从空状态开始。"
                onInvalidChange={handleFieldInvalid}
                onCommit={(ms) => {
                  if (ms === undefined) return;
                  updateTimeline('timeline.duration', (tl) => ({ ...tl, durationMs: ms }));
                }}
              />
              <div className="tl-field">
                <label htmlFor="tl-initial-active" className="tl-label">
                  初始在场角色
                </label>
                <select
                  id="tl-initial-active"
                  className="tl-select"
                  value={timeline.initialActiveId ?? ''}
                  onChange={(e) => {
                    const val = e.target.value;
                    updateTimeline('timeline.initialActive', (tl) => {
                      const next = { ...tl };
                      if (val) next.initialActiveId = val;
                      else delete next.initialActiveId;
                      return next;
                    });
                  }}
                >
                  <option value="">主角色（默认）</option>
                  {partyIds.map((cid) => (
                    <option key={cid} value={cid}>
                      {characterName(data, cid)}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          </fieldset>

          {/* Tracks, selected detail, and equivalent paginated table */}
          <TimelineTrackView
            timeline={timeline}
            result={timelineResult}
            tracks={tracks}
            tableRows={tableRows}
            unit={unit}
            mode={mode}
            localInvalid={hasLocalInvalid}
            onDragWindowBuff={(buffId, startMs, endMs, undoTag) => {
              updateTimeline(undoTag, (tl) => ({
                ...tl,
                buffs: tl.buffs.map((b) =>
                  b.id === buffId && b.trigger.kind === 'window'
                    ? { ...b, trigger: { kind: 'window', startMs, endMs } }
                    : b,
                ),
              }));
            }}
            onFocusBuffForm={(buffId) => locateElement(`tl-buff-${buffId}-trig-kind`)}
            onFocusItem={locateElement}
            onOpenHitZone={onOpenHitZone}
            onAnnounce={announce}
          />

          {/* Action Editor */}
          <TimelineActionsForm
            timeline={timeline}
            input={input}
            data={data}
            plugin={plugin}
            unit={unit}
            expandedActionId={expandedActionId}
            onExpandAction={setExpandedActionId}
            onUpdateTimeline={updateTimeline}
            onRequestDeleteAction={requestDeleteAction}
            onRequestDeleteHit={requestDeleteHit}
            onInvalidChange={handleFieldInvalid}
            onAnnounce={announce}
          />

          {/* Buff Editor */}
          <TimelineBuffsForm
            timeline={timeline}
            input={input}
            data={data}
            modifiers={modifiers}
            unit={unit}
            expandedBuffId={expandedBuffId}
            onExpandBuff={setExpandedBuffId}
            onUpdateTimeline={updateTimeline}
            onRequestDeleteBuff={requestDeleteBuff}
            onInvalidChange={handleFieldInvalid}
            onAnnounce={announce}
          />

          {/* F52-F56 Unverified Policies */}
          <TimelinePoliciesPanel
            policies={input.policies}
            hasUnresolvedError={hasUnresolvedError}
            unverifiedUses={timelineResult?.unverified ?? []}
            onPolicyChange={onPolicyChange}
            onLocateItem={locateElement}
          />

          {/* Same-millisecond event order note */}
          <details className="tl-details">
            <summary>同一时刻的处理顺序</summary>
            <p className="tl-help">
              同一毫秒内依次处理：自然到期和间隔衰减；定时终止；切换角色；指定时间触发的
              Buff；动作开始；延迟触发；逐次命中；动作结束。动作开始时触发的 Buff
              会影响同一时刻的命中。某次命中触发的 Buff
              不影响该次命中，但会影响同一时刻之后的命中。这是本计算器的计算约定。
            </p>
          </details>

          {/* Footer actions */}
          <div className="tl-footer-actions">
            <div>
              <button type="button" className="btn btn-ghost" onClick={exportStaticCopy}>
                导出为静态副本
              </button>
              <p className="tl-help">
                导出一份不含时间轴的构筑副本，当前构筑不变。旧版本程序无法读取带时间轴的文件，需要在旧版本中使用时请导出静态副本。
              </p>
            </div>
            <button type="button" className="btn btn-ghost" onClick={deleteTimeline}>
              删除时间轴
            </button>
          </div>
        </div>
      )}

      {/* Confirmation dialog for deleting referenced actions / hits / tracks */}
      <TimelineDeleteDialog
        open={pendingDelete !== null}
        targetLabel={pendingDelete?.targetLabel ?? ''}
        dependencies={pendingDelete?.dependencies ?? []}
        onConfirm={confirmPendingDelete}
        onCancel={cancelPendingDelete}
      />
    </section>
  );
}
