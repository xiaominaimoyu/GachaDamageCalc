// Application shell: data loading, the document (one CalcInput with undo history),
// view state, persistence, import/export and the toast layer.

import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import { getCatalogued } from '../catalog';
import { evaluateBuild, withoutTimeline } from '../engine';
import type { BuildEvaluation, CalcMode, CalcResult, GamePlugin, TimelineResult } from '../engine';
import { findPlugin, gamePlugins } from '../games/registry';
import { exportBuildChecked, importBuild, isWithinSizeLimit } from '../schema/safeImport';
import type { CalcInput, GameData, Modifier, PartyMember, RotationStep } from '../schema/types';
import { BuildPanel } from './BuildPanel';
import { CalibrationPanel, SEED_RECORDS } from './CalibrationPanel';
import type { CalibRecord } from './CalibrationPanel';
import { ControlDeck } from './ControlDeck';
import type { SavedView } from './ControlDeck';
import { DataLedger, PLACEHOLDER_NOTICE } from './DataLedger';
import { EffectCatalog } from './EffectCatalog';
import type { EffectCatalogActions } from './EffectCatalog';
import { newEffectAction, toEffectAction } from './effectCatalog';
import { ResultStage } from './ResultStage';
import { DiffStage } from './DiffStage';
import type { Snapshot } from './diff';
import { RotationEditor } from './RotationEditor';
import type { RotationActions } from './RotationEditor';
import { TimelineDeleteDialog } from './timeline/TimelineDeleteDialog';
import { TimelineEditor } from './timeline/TimelineEditor';
import {
  cascadeDeleteStepsInTimeline,
  findStepDependencies,
  markStepsDeletedInTimeline,
  remapTimelineOnDuplicateSteps,
  remapTimelineOnInsertStep,
  remapTimelineOnMoveStep,
  type TimelineDependency,
} from './timeline/model';
import { BrandMark, TopBar } from './TopBar';
import { Icon, Notice } from './controls';
import { activeIdsOf, convertReports, rewriteInactiveReason } from './inputModel';
import { ZoneDrawer } from './ZoneDrawer';
import { UNPUBLISHED_TOAST, inputHasUnpublished, pendingSkillNote } from './unpublished';
import { downloadText, readStore, removeStore, writeStore } from './lib';
import {
  docReducer,
  duplicateSteps,
  insertStep,
  moveStep,
  promoteTeammate,
  removeSteps,
  setManyToggles,
  setPolicy,
  setStack,
  toggleOnStep,
  unsetPolicy,
  withEnemy,
  withEnemyRes,
  withEnemyTier,
  withMember,
  withStep,
  withStepAction,
} from './state';
import type { DocState } from './state';

export { PLACEHOLDER_NOTICE };
export const ESTIMATE_NOTICE = '估算，未经实测对照';

const EMPTY_RESULT: CalcResult = {
  ok: false,
  steps: [],
  totalNoCrit: 0,
  totalCrit: 0,
  totalExpected: 0,
  warnings: [],
  issues: [],
};

function safeEvaluateBuild(
  ...args: Parameters<typeof evaluateBuild>
): { evalOut: BuildEvaluation; failed: boolean } {
  try {
    return { evalOut: evaluateBuild(...args), failed: false };
  } catch (err) {
    console.error(err);
    return { evalOut: { mode: 'static', result: EMPTY_RESULT }, failed: true };
  }
}

const SECTION_IDS = ['result', 'build', 'rotation', 'timeline', 'deck', 'calibration', 'ledger'];

interface Toast {
  id: number;
  message: string;
  tone: 'info' | 'ok' | 'bad';
  action?: { label: string; run: () => void };
}

function Sky() {
  return (
    <div className="sky" aria-hidden="true">
      <span className="sky-aurora" />
      <span className="sky-aurora-2" />
      <span className="sky-grid" />
      <span className="sky-grain" />
      <span className="sky-vignette" />
    </div>
  );
}

function isCalibArray(value: unknown): value is CalibRecord[] {
  return (
    Array.isArray(value) &&
    value.every(
      (r) =>
        r !== null &&
        typeof r === 'object' &&
        typeof (r as CalibRecord).id === 'string' &&
        typeof (r as CalibRecord).label === 'string' &&
        typeof (r as CalibRecord).stepIndex === 'number' &&
        typeof (r as CalibRecord).note === 'string' &&
        ((r as CalibRecord).observed === null || typeof (r as CalibRecord).observed === 'number'),
    )
  );
}

function restoreInput(plugin: GamePlugin, data: GameData): CalcInput {
  const stored = readStore<{ gameId: string; file: string }>('doc');
  if (stored && stored.gameId === plugin.id && typeof stored.file === 'string') {
    const parsed = importBuild(stored.file);
    if (parsed.ok && parsed.value.input.dataVersion === data.manifest.dataVersion) return parsed.value.input;
  }
  return plugin.sampleInput?.(data) ?? fallbackInput(data);
}

interface StoredView {
  id: string;
  name: string;
  file: string;
}

interface StoredActionError {
  file: string;
  message: string;
}

interface RejectedView extends StoredActionError {
  view: StoredView;
}

function storedDocActionError(plugin: GamePlugin): StoredActionError | undefined {
  const stored = readStore<{ gameId: string; file: string }>('doc');
  if (stored && stored.gameId === plugin.id && typeof stored.file === 'string') {
    const parsed = importBuild(stored.file);
    if (!parsed.ok && parsed.actionError) return { file: stored.file, message: parsed.message };
  }
  return undefined;
}

function storedViewActionErrors(): RejectedView[] {
  const stored = readStore<StoredView[]>('views');
  if (!Array.isArray(stored)) return [];
  const out: RejectedView[] = [];
  for (const v of stored) {
    if (typeof v?.file !== 'string') continue;
    const parsed = importBuild(v.file);
    if (!parsed.ok && parsed.actionError) out.push({ view: v, file: v.file, message: parsed.message });
  }
  return out;
}

function fallbackInput(data: GameData): CalcInput {
  const first = Object.values(data.characters)[0];
  const weapon = Object.values(data.weapons)[0];
  const member: PartyMember = {
    characterId: first?.id ?? '',
    level: 90,
    chain: 0,
    weaponId: weapon?.id ?? '',
    weaponLevel: 90,
    refine: 1,
    echoes: [],
  };
  const skill = first?.skills[0];
  const step: RotationStep = {
    action: { id: 'step-1', skillId: skill?.id ?? '', hitLabel: skill?.hits[0]?.label, skillLevel: 10 },
    count: 1,
    toggles: [],
  };
  return {
    gameId: data.manifest.gameId,
    dataVersion: data.manifest.dataVersion,
    main: member,
    teammates: [],
    enemy: { level: 90, res: {} },
    rotation: { name: '新轮次', steps: [step] },
    customModifiers: [],
  };
}

function Workspace({
  plugin,
  data,
  gameId,
  onGame,
}: {
  plugin: GamePlugin;
  data: GameData;
  gameId: string;
  onGame: (id: string) => void;
}) {
  const [doc, dispatch] = useReducer(
    docReducer,
    undefined,
    (): DocState => ({ past: [], present: restoreInput(plugin, data), future: [], lastTag: null }),
  );
  const input = doc.present;

  const [mode, setMode] = useState<CalcMode>('crit');
  const [focus, setFocus] = useState(0);
  const [matchNameType, setMatchNameType] = useState(false);
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [openZone, setOpenZone] = useState<string | null>(null);
  const [drawerScroll, setDrawerScroll] = useState<string | undefined>(undefined);
  const [openHitDrawer, setOpenHitDrawer] = useState<{
    actionId: string;
    hitId: string;
    zoneKey: string;
    triggerEl: HTMLElement | null;
  } | null>(null);
  const [timelineLocalInvalid, setTimelineLocalInvalid] = useState(false);
  const [timelineResetEpoch, setTimelineResetEpoch] = useState(0);
  const [pendingStepDelete, setPendingStepDelete] = useState<{
    indices: number[];
    dependencies: TimelineDependency[];
    triggerEl: HTMLElement | null;
  } | null>(null);
  const saveFailedNotifiedRef = useRef(false);
  const viewsSaveFailedRef = useRef(false);
  const [views, setViews] = useState<SavedView[]>(() => {
    const stored = readStore<{ id: string; name: string; file: string }[]>('views');
    if (!Array.isArray(stored)) return [];
    const out: SavedView[] = [];
    for (const v of stored) {
      const parsed = typeof v?.file === 'string' ? importBuild(v.file) : undefined;
      if (parsed?.ok) out.push({ id: v.id, name: v.name, input: parsed.value.input });
    }
    return out;
  });
  const [docActionError, setDocActionError] = useState(() => storedDocActionError(plugin));
  const [rejectedViews, setRejectedViews] = useState(storedViewActionErrors);
  const [records, setRecords] = useState<CalibRecord[]>(() => {
    const stored = readStore<unknown>('calib');
    return isCalibArray(stored) ? stored : SEED_RECORDS;
  });
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [snapshots, setSnapshots] = useState<Snapshot[]>([]);
  const snapSeq = useRef(0);
  const [active, setActive] = useState('result');
  const fileRef = useRef<HTMLInputElement>(null);
  const toastId = useRef(0);

  const buildEval = useMemo(
    () => safeEvaluateBuild(plugin, data, input, { matchNameType, contributionMode: mode }),
    [plugin, data, input, matchNameType, mode],
  );
  const timelineActive = buildEval.evalOut.mode === 'timeline';
  const timelineResult: TimelineResult | undefined =
    buildEval.evalOut.mode === 'timeline' ? buildEval.evalOut.result : undefined;

  // Static snapshot result: when timeline is off, reuse buildEval directly (zero extra work);
  // when timeline is on, compute static snapshot for the side-by-side reference readout.
  const staticEval = useMemo(() => {
    if (buildEval.evalOut.mode === 'static') {
      return { result: buildEval.evalOut.result, failed: buildEval.failed };
    }
    const s = safeEvaluateBuild(plugin, data, withoutTimeline(input), { matchNameType, contributionMode: mode });
    return {
      result: s.evalOut.mode === 'static' ? s.evalOut.result : EMPTY_RESULT,
      failed: s.failed,
    };
  }, [buildEval, plugin, data, input, matchNameType, mode]);
  const evaluation = { result: staticEval.result, failed: buildEval.failed || staticEval.failed };
  const result = staticEval.result;

  // The other S6 reading, so calibration records show both errors side by side.
  const altEvaluation = useMemo(() => {
    const base = withoutTimeline(input);
    const out = safeEvaluateBuild(
      plugin,
      data,
      { ...base, policies: { ...(base.policies ?? {}), s6Double: base.policies?.s6Double === 'single' ? 'double' : 'single' } },
      { matchNameType, contributionMode: mode },
    );
    return { result: out.evalOut.mode === 'static' ? out.evalOut.result : EMPTY_RESULT, failed: out.failed };
  }, [plugin, data, input, matchNameType, mode]);
  const altResult = altEvaluation.result;

  // In-memory only: refreshing clears the snapshots, nothing is written to storage.
  const captureSnapshot = useCallback(() => {
    snapSeq.current += 1;
    const n = snapSeq.current;
    const snap: Snapshot = { id: `snap-${n}`, at: new Date().toISOString(), label: `对照 ${n}`, result };
    setSnapshots((prev) => [...prev, snap].slice(-10));
  }, [result]);

  const modifiers = useMemo(() => {
    const map = new Map<string, Modifier>();
    const all = [...plugin.collectModifiers(input, data), ...input.customModifiers, ...(input.enemy.extra ?? [])];
    for (const m of all) if (!map.has(m.id)) map.set(m.id, m);
    return map;
  }, [plugin, data, input]);

  const pushToast = useCallback((message: string, tone: Toast['tone'] = 'info', action?: Toast['action']) => {
    const id = ++toastId.current;
    setToasts((t) => [...t.slice(-2), { id, message, tone, action }]);
    window.setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 6500);
  }, []);

  const unpublished = inputHasUnpublished(data, input);
  const pendingSkills = pendingSkillNote(data, input, plugin);
  const unpublishedToast = pendingSkills?.skillToast ?? UNPUBLISHED_TOAST;
  const calcFailed = (evaluation.failed || altEvaluation.failed) && !unpublished;
  const unpublishedToastFor = useRef<string | null>(null);
  useEffect(() => {
    if (!unpublished) {
      unpublishedToastFor.current = null;
      return;
    }
    const key = [
      input.main.characterId,
      input.main.weaponId,
      ...input.main.echoes.map((e) => e.setId),
      ...input.teammates.flatMap((m) => [m.characterId, m.weaponId, ...m.echoes.map((e) => e.setId)]),
      ...input.rotation.steps.map((s) => s.action.skillId),
      ...input.rotation.steps.map((s) => s.action.effectId),
    ].join('\0');
    if (unpublishedToastFor.current === key) return;
    unpublishedToastFor.current = key;
    pushToast(unpublishedToast, 'info');
  }, [unpublished, unpublishedToast, input, pushToast]);

  const edit = useCallback((tag: string, produce: (i: CalcInput) => CalcInput) => {
    dispatch({ type: 'edit', tag, produce });
  }, []);

  const undo = useCallback(() => {
    setOpenHitDrawer(null);
    dispatch({ type: 'undo' });
  }, []);
  const redo = useCallback(() => {
    setOpenHitDrawer(null);
    dispatch({ type: 'redo' });
  }, []);

  /* persistence */
  useEffect(() => {
    // Keep the original conflicting build until the user explicitly replaces it.
    if (docActionError) return;
    const t = window.setTimeout(() => {
      const checked = exportBuildChecked(input);
      if (!checked.ok) {
        if (!saveFailedNotifiedRef.current) {
          saveFailedNotifiedRef.current = true;
          pushToast('当前构筑超过 256 KiB，本次修改未保存到本机。上次保存的内容仍保留，当前编辑也仍在页面中。', 'bad');
        }
        return;
      }
      const ok = writeStore('doc', { gameId, file: checked.text });
      if (!ok) {
        if (!saveFailedNotifiedRef.current) {
          saveFailedNotifiedRef.current = true;
          pushToast('本机保存失败：当前编辑仍在页面中，请检查浏览器存储设置或导出文件备份。', 'bad');
        }
      } else {
        saveFailedNotifiedRef.current = false;
      }
    }, 350);
    return () => window.clearTimeout(t);
  }, [input, gameId, docActionError, pushToast]);

  useEffect(() => {
    const serialized: StoredView[] = [];
    for (const v of views) {
      const checked = exportBuildChecked(v.input);
      if (checked.ok) serialized.push({ id: v.id, name: v.name, file: checked.text });
    }
    const ok = writeStore('views', [...serialized, ...rejectedViews.map((r) => r.view)]);
    if (!ok) {
      if (!viewsSaveFailedRef.current) {
        viewsSaveFailedRef.current = true;
        pushToast('本机保存视图失败：请检查浏览器存储设置。', 'bad');
      }
    } else {
      viewsSaveFailedRef.current = false;
    }
  }, [views, rejectedViews, pushToast]);

  useEffect(() => {
    writeStore('calib', records);
  }, [records]);

  /* keyboard shortcuts */
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const typing = target !== null && /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName);
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        if (typing) return;
        e.preventDefault();
        if (e.shiftKey) redo();
        else undo();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [undo, redo]);

  /* scroll spy for the fixed navigation */
  useEffect(() => {
    const nodes = SECTION_IDS.map((id) => document.getElementById(id)).filter((n): n is HTMLElement => n !== null);
    if (nodes.length === 0 || typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries.filter((e) => e.isIntersecting).sort((a, b) => b.intersectionRatio - a.intersectionRatio);
        const first = visible[0];
        if (first) setActive(first.target.id);
      },
      { rootMargin: '-80px 0px -55% 0px', threshold: [0.05, 0.25, 0.5] },
    );
    for (const n of nodes) observer.observe(n);
    return () => observer.disconnect();
  }, []);

  /* focus and selection are derived, never clamped in an effect */
  const stepCount = input.rotation.steps.length;
  const safeFocus = Math.min(focus, Math.max(stepCount - 1, 0));
  const effectiveSelected = useMemo(
    () => new Set([...selected].filter((i) => i < stepCount)),
    [selected, stepCount],
  );

  const converts = useMemo(
    () => (plugin.inputs?.convert ? convertReports(plugin, data, input, safeFocus, result, modifiers) : []),
    [plugin, data, input, safeFocus, result, modifiers],
  );
  const closeDrawer = useCallback(() => {
    setOpenZone(null);
    setDrawerScroll(undefined);
    setOpenHitDrawer((prev) => {
      if (prev?.triggerEl) {
        const el = prev.triggerEl;
        window.requestAnimationFrame(() => el.focus());
      }
      return null;
    });
  }, []);

  const effectCatalogActions: EffectCatalogActions = {
    useForCurrent: (effectId) => {
      const step = input.rotation.steps[safeFocus];
      const name = getCatalogued(data.effects, effectId)?.name ?? effectId;
      if (!step) {
        pushToast('请先在轮次中选择一个步骤，或新增为效应步骤。', 'info');
        return;
      }
      edit(`step${safeFocus}.effect`, (i) => withStep(i, safeFocus, { action: toEffectAction(step.action, effectId) }));
      pushToast(`第 ${safeFocus + 1} 步已设为「${name}」，请选择层数。`, 'ok');
    },
    addAsStep: (effectId) => {
      const template = input.rotation.steps[safeFocus];
      const name = getCatalogued(data.effects, effectId)?.name ?? effectId;
      const step: RotationStep = {
        action: newEffectAction(`step-${Date.now()}`, effectId, template?.action.skillLevel ?? 10),
        count: 1,
        toggles: [],
      };
      const at = input.rotation.steps.length === 0 ? 0 : safeFocus + 1;
      edit('step.add', (i) => insertStep(i, at, step));
      setFocus(at);
      pushToast(`已新增「${name}」效应步骤，请选择层数。`, 'ok');
    },
  };

  const actions: RotationActions = {
    focus: setFocus,
    select: (index, on) =>
      setSelected((s) => {
        const next = new Set(s);
        if (on) next.add(index);
        else next.delete(index);
        return next;
      }),
    selectAll: (indices) => setSelected(new Set(indices)),
    clearSelection: () => setSelected(new Set()),
    add: () => {
      const template = input.rotation.steps[safeFocus];
      const character = getCatalogued(data.characters, input.main.characterId);
      const skill = character?.skills[0];
      const id = `step-${Date.now()}`;
      // When the current step is an effect step, the new step is the same effect with its stacks.
      const fromEffect = template?.action.effectId !== undefined;
      const action: RotationStep['action'] = fromEffect
        ? { ...template.action, id }
        : {
            id,
            skillId: template?.action.skillId ?? skill?.id ?? '',
            hitLabel: template?.action.hitLabel ?? skill?.hits[0]?.label,
            skillLevel: template?.action.skillLevel ?? 10,
          };
      if (fromEffect) {
        delete action.skillId;
        if (action.hitLabel === undefined) delete action.hitLabel;
      }
      const step: RotationStep = {
        action,
        count: 1,
        toggles: [...(template?.toggles ?? [])],
      };
      edit('step.add', (i) => {
        const next = insertStep(i, safeFocus + 1, step);
        return next.timeline
          ? { ...next, timeline: remapTimelineOnInsertStep(next.timeline, safeFocus + 1) }
          : next;
      });
      setFocus(safeFocus + 1);
      pushToast(fromEffect ? '已新增效应步骤，沿用当前步的效应与层数。' : '已新增步骤，增益沿用当前步。', 'ok');
    },
    duplicate: (indices) => {
      edit('step.duplicate', (i) => {
        const next = duplicateSteps(i, indices);
        return next.timeline
          ? { ...next, timeline: remapTimelineOnDuplicateSteps(next.timeline, indices) }
          : next;
      });
      pushToast(`已复制 ${indices.length} 个步骤。`, 'ok');
    },
    remove: (indices) => {
      if (indices.length === 0) return;
      if (input.timeline) {
        const deps = findStepDependencies(input.timeline, indices);
        if (deps.length > 0) {
          setPendingStepDelete({
            indices,
            dependencies: deps,
            triggerEl: document.activeElement as HTMLElement | null,
          });
          return;
        }
      }
      edit('step.remove', (i) => {
        const formerIds = new Map<number, string>();
        for (const idx of indices) {
          const s = i.rotation.steps[idx];
          if (s) formerIds.set(idx, s.action.id);
        }
        const next = removeSteps(i, indices);
        return next.timeline
          ? { ...next, timeline: markStepsDeletedInTimeline(next.timeline, indices, formerIds) }
          : next;
      });
      setSelected(new Set());
      setOpenZone(null);
      pushToast(`已删除 ${indices.length} 个步骤。`, 'bad', { label: '撤销', run: undo });
    },
    move: (from, to) => {
      edit('step.move', (i) => {
        const next = moveStep(i, from, to);
        return next.timeline
          ? { ...next, timeline: remapTimelineOnMoveStep(next.timeline, from, to) }
          : next;
      });
      setFocus(to);
    },
    patchStep: (index, patch, tag) => edit(tag, (i) => withStep(i, index, patch)),
    patchAction: (index, patch, tag) => edit(tag, (i) => withStepAction(i, index, patch)),
  };

  const onMember = (which: 'main' | number, patch: Partial<PartyMember>, tag: string) =>
    edit(tag, (i) => withMember(i, which, patch));

  const loadPreset = (id: string) => {
    const preset = plugin.presets?.(data).find((p) => p.id === id);
    if (!preset) return;
    edit('preset.load', () => preset.input);
    setFocus(0);
    setSelected(new Set());
    setOpenZone(null);
    setOpenHitDrawer(null);
    setTimelineResetEpoch((n) => n + 1); setTimelineLocalInvalid(false);
    pushToast(`已载入视图「${preset.label}」。`, 'ok', { label: '撤销', run: undo });
  };

  const loadView = (id: string) => {
    const view = views.find((v) => v.id === id);
    if (!view) return;
    edit('view.load', () => view.input);
    setFocus(0);
    setSelected(new Set());
    setOpenHitDrawer(null);
    setTimelineResetEpoch((n) => n + 1);
    pushToast(`已载入「${view.name}」。`, 'ok', { label: '撤销', run: undo });
  };

  const saveView = () => {
    const checked = exportBuildChecked(input);
    if (!checked.ok) {
      pushToast('当前构筑超过 256 KiB，无法保存视图。请减少时间轴条目或来源记录后再保存。', 'bad');
      return;
    }
    const name = `视图 ${views.length + 1} · ${input.rotation.steps.length} 步`;
    const view: SavedView = { id: `v-${Date.now()}`, name, input };
    const nextViews = [...views, view];
    const serialized: StoredView[] = [];
    for (const v of nextViews) {
      const c = exportBuildChecked(v.input);
      if (c.ok) serialized.push({ id: v.id, name: v.name, file: c.text });
    }
    const ok = writeStore('views', [...serialized, ...rejectedViews.map((r) => r.view)]);
    if (!ok) {
      viewsSaveFailedRef.current = true;
      pushToast('本机保存视图失败：请检查浏览器存储设置或清理旧视图后重试。', 'bad');
      return;
    }
    viewsSaveFailedRef.current = false;
    setViews(nextViews);
    pushToast(`已保存「${name}」，只存在本机浏览器。`, 'ok');
  };

  const deleteView = (id: string) => {
    const view = views.find((v) => v.id === id);
    if (!view) return;
    setViews((v) => v.filter((x) => x.id !== id));
    pushToast(`已删除视图「${view.name}」。`, 'bad', {
      label: '撤销',
      run: () => setViews((v) => [...v, view]),
    });
  };

  const resetAll = () => {
    edit('reset', () => plugin.sampleInput?.(data) ?? fallbackInput(data));
    setSelected(new Set());
    setOpenZone(null);
    setOpenHitDrawer(null);
    setFocus(0);
    setTimelineResetEpoch((n) => n + 1);
    pushToast('已重置为示例构筑。', 'bad', { label: '撤销', run: undo });
  };

  const randomize = () => {
    edit('randomize', (i) => {
      const stacks = plugin.collectModifiers(i, data).filter((m) => m.stacks);
      let next = i;
      for (const m of stacks) {
        const max = m.stacks?.max ?? 0;
        next = setStack(next, m.id, Math.floor(Math.random() * (max + 1)));
      }
      const toggles = [...new Set(plugin.collectModifiers(i, data).filter((m) => m.toggle).map((m) => m.toggle!))];
      const steps = next.rotation.steps.map((s) => ({
        ...s,
        toggles: toggles.filter(() => Math.random() < 0.6),
      }));
      next = { ...next, rotation: { ...next.rotation, steps } };
      return withEnemy(next, { level: 80 + Math.floor(Math.random() * 21) });
    });
    pushToast('已随机生成一组条件，用于敏感性观察。', 'info', { label: '撤销', run: undo });
  };

  const clearStep = () => {
    edit('step.clear', (i) => withStep(i, safeFocus, { toggles: [] }));
    pushToast(`已清空第 ${safeFocus + 1} 步的增益开关。`, 'info', { label: '撤销', run: undo });
  };

  const applyTogglesToAll = () => {
    const source = input.rotation.steps[safeFocus];
    if (!source) return;
    const all = plugin.collectModifiers(input, data).filter((m) => m.toggle).map((m) => m.toggle!);
    const on = new Set(source.toggles);
    edit('step.applyAll', (i) => {
      let next = i;
      for (const t of new Set(all)) next = setManyToggles(next, i.rotation.steps.map((_, n) => n), t, on.has(t));
      return next;
    });
    pushToast(`已把第 ${safeFocus + 1} 步的增益状态套用到全部 ${stepCount} 步。`, 'ok', { label: '撤销', run: undo });
  };

  const doExport = () => {
    const checked = exportBuildChecked(input);
    if (!checked.ok) {
      pushToast('当前构筑超过 256 KiB，未导出。请减少时间轴条目或来源记录后再导出，或导出为静态副本。', 'bad');
      return;
    }
    downloadText(`build-${input.gameId}-${input.rotation.steps.length}steps.json`, checked.text);
    pushToast('构筑已导出为 JSON。', 'ok');
  };

  const onFile = async (file: File | undefined) => {
    if (!file) return;
    if (!isWithinSizeLimit(file.size)) {
      pushToast('文件超过 256 KiB，已拒绝。', 'bad');
      return;
    }
    const text = await file.text();
    const parsed = importBuild(text);
    if (!parsed.ok) {
      pushToast(`导入失败：${parsed.message}`, 'bad');
      return;
    }
    if (parsed.value.input.gameId !== plugin.id) {
      pushToast('导入失败：构筑属于另一个游戏。', 'bad');
      return;
    }
    edit('import', () => parsed.value.input);
    setSelected(new Set());
    setOpenZone(null);
    setOpenHitDrawer(null);
    setFocus(0);
    setTimelineResetEpoch((n) => n + 1);
    pushToast('构筑已导入并通过校验。', 'ok', { label: '撤销', run: undo });
  };

  const drawerZone = openZone === null ? undefined : result.steps[safeFocus]?.zonesByMode[mode].find((z) => z.key === openZone);
  const drawerSlot = openZone === null ? 0 : (result.steps[safeFocus]?.zones.findIndex((z) => z.key === openZone) ?? 0);
  const hasPlaceholder = [...Object.values(data.characters), ...Object.values(data.weapons), ...Object.values(data.echoSets)].some(
    (r) => r.provenance.placeholder === true,
  );

  const activeIds = activeIdsOf(result, safeFocus);
  const drawerInactive = (result.steps[safeFocus]?.inactive ?? []).map((u) => ({
    ...u,
    reason: rewriteInactiveReason(u.reason, modifiers, activeIds, plugin.inputs?.stackGate),
  }));

  return (
    <div className="shell">
      <TopBar
        plugins={gamePlugins}
        gameId={gameId}
        onGame={onGame}
        mode={mode}
        onMode={setMode}
        canUndo={doc.past.length > 0}
        canRedo={doc.future.length > 0}
        onUndo={undo}
        onRedo={redo}
        onImport={() => fileRef.current?.click()}
        onExport={doExport}
        onReset={resetAll}
        active={active}
      />
      <input
        ref={fileRef}
        type="file"
        accept="application/json,.json"
        className="file-input"
        aria-label="导入构筑文件"
        onChange={(e) => {
          void onFile(e.target.files?.[0]);
          e.target.value = '';
        }}
      />

      <div className="wrap">
        {docActionError && (
          <div>
            <Notice tone="bad">
              无法读取上次保存的构筑。{docActionError.message}。当前显示临时构筑，原保存内容已保留，自动保存已暂停。
            </Notice>
            <button type="button" className="btn btn-sm" onClick={() => downloadText('saved-build-original.json', docActionError.file)}>
              下载原始构筑
            </button>{' '}
            <button type="button" className="btn btn-sm" onClick={() => setDocActionError(undefined)}>
              用当前构筑替换原保存内容
            </button>
          </div>
        )}
        {rejectedViews.map((r, index) => (
          <div key={index}>
            <Notice tone="bad">
              无法读取已保存视图「{typeof r.view.name === 'string' ? r.view.name : `第 ${index + 1} 个`}」。{r.message}。原保存内容已保留。
            </Notice>
            <button type="button" className="btn btn-sm" onClick={() => downloadText(`saved-view-${index + 1}-original.json`, r.file)}>
              下载原始视图
            </button>{' '}
            <button
              type="button"
              className="btn btn-sm"
              onClick={() => setRejectedViews((rs) => rs.filter((_, i) => i !== index))}
            >
              删除此无效视图
            </button>
          </div>
        ))}
        <section className="hero">
          <div>
            <span className="eyebrow">DAMAGE PIPELINE · {data.manifest.dataVersion}</span>
            <h1 className="hero-title">把一段伤害，拆成 {plugin.zones.length} 个乘区。</h1>
            <p className="hero-lede">
              录入构筑与轮次，逐项打开增益，实时看到每个乘区怎么把基础数值推到最终数字。
              所有结果为估算，未经实测对照。
            </p>
            <div className="hero-tags">
              <span className="chip" data-tone="gold">当前游戏</span>
              <span className="chip" data-tone="cyan">{stepCount} 步轮次</span>
              <span className="chip" data-tone="violet">{plugin.zones.length} 个乘区</span>
              <span className="chip">{input.teammates.length + 1} 人队伍</span>
              {hasPlaceholder && <span className="chip" data-tone="warn">{PLACEHOLDER_NOTICE}</span>}
            </div>
          </div>
          <div className="hero-side">
            <p className="notice" data-tone="info" role="status">
              <Icon name="info" />
              <span>{ESTIMATE_NOTICE}</span>
            </p>
            <p className="tiny muted">
              数据状态 <strong>draft</strong> · C01–C10 对照未进行 · 计算结果不是官方数值。
              截图与账号信息不进仓库。
            </p>
          </div>
        </section>

        <main className="columns">
          <div className="col col-left">
            <BuildPanel
              data={data}
              plugin={plugin}
              input={input}
              onMember={onMember}
              onPromote={(index) => {
                edit('member.promote', (i) => promoteTeammate(i, index));
                pushToast('已切换主输出，轮次技能可能需要重新选择。', 'info', { label: '撤销', run: undo });
              }}
            />
          </div>

          <div className="col col-center">
            <ResultStage
              plugin={plugin}
              input={input}
              result={result}
              mode={mode}
              onMode={setMode}
              focus={safeFocus}
              openZone={openZone}
              onOpenZone={(key) => {
                setOpenHitDrawer(null);
                setOpenZone(key);
                setDrawerScroll(undefined);
              }}
              unpublished={unpublished}
              unpublishedMessage={pendingSkills?.skillEmpty}
              calcError={calcFailed}
              timelineActive={timelineActive}
              timelineResult={timelineResult}
              timelineLocalInvalid={timelineLocalInvalid}
              hasDisabledTimeline={input.timeline !== undefined && input.timeline.enabled === false}
              onOpenHitZone={(hit, zoneKey, triggerEl) => {
                setOpenZone(null);
                setOpenHitDrawer({ actionId: hit.actionId, hitId: hit.hitId, zoneKey, triggerEl });
              }}
            />
            {!result.ok && !unpublished && !calcFailed && (
              <Notice tone="bad">
                输入未满足校验条件，因此不给出数字。请按上方错误提示修正后再看结果。
              </Notice>
            )}
            <DiffStage
              snapshots={snapshots}
              onCapture={captureSnapshot}
              onDelete={(id) => setSnapshots((prev) => prev.filter((s) => s.id !== id))}
              timelineActive={timelineActive}
            />
            <RotationEditor
              data={data}
              plugin={plugin}
              input={input}
              result={result}
              mode={mode}
              focus={safeFocus}
              selected={effectiveSelected}
              actions={actions}
            />
            <TimelineEditor
              key={timelineResetEpoch}
              plugin={plugin}
              data={data}
              input={input}
              mode={mode}
              staticResult={result}
              timelineResult={timelineResult}
              modifiers={modifiers}
              onEdit={edit}
              onPolicyChange={(key, value) => edit(`policy.${key}`, (i) => setPolicy(i, key, value))}
              onOpenHitZone={(hit, zoneKey, triggerEl) => {
                setOpenZone(null);
                setOpenHitDrawer({ actionId: hit.actionId, hitId: hit.hitId, zoneKey, triggerEl });
              }}
              onLocalInvalidChange={setTimelineLocalInvalid}
              onToast={pushToast}
            />
            <CalibrationPanel
              result={result}
              altResult={altResult}
              mode={mode}
              stepCount={stepCount}
              records={records}
              timelineActive={timelineActive}
              onChange={(id, patch) => setRecords((rs) => rs.map((r) => (r.id === id ? { ...r, ...patch } : r)))}
              onAdd={() =>
                setRecords((rs) => [
                  ...rs,
                  {
                    id: `C${String(rs.length + 1).padStart(2, '0')}`,
                    label: `第 ${safeFocus + 1} 步 · 新记录`,
                    observed: null,
                    stepIndex: safeFocus,
                    note: '',
                  },
                ])
              }
              onRemove={(id) => {
                const gone = records.find((r) => r.id === id);
                setRecords((rs) => rs.filter((r) => r.id !== id));
                if (gone) {
                  pushToast(`已删除记录 ${gone.id}。`, 'bad', { label: '撤销', run: () => setRecords((rs) => [...rs, gone]) });
                }
              }}
              onSeed={() => {
                setRecords(SEED_RECORDS);
                pushToast('已载入文档记录的三发比对（非标准用例）。', 'info');
              }}
            />
            <DataLedger data={data} plugin={plugin} />
            <EffectCatalog data={data} plugin={plugin} actions={effectCatalogActions} />
          </div>

          <div className="col col-right col-sticky">
            <ControlDeck
              plugin={plugin}
              data={data}
              input={input}
              focus={safeFocus}
              matchNameType={matchNameType}
              views={views}
              converts={converts}
              onPolicy={(key, value, tag) => edit(tag, (i) => setPolicy(i, key, value))}
              onPolicyNumber={(key, value, tag) =>
                edit(tag, (i) => (value === undefined ? unsetPolicy(i, key) : setPolicy(i, key, value)))
              }
              onPolicyClear={(keys, tag) => edit(tag, (i) => keys.reduce((acc, key) => unsetPolicy(acc, key), i))}
              onStack={(id, count, tag) => edit(tag, (i) => setStack(i, id, count))}
              onToggle={(toggleId, tag) => edit(tag, (i) => toggleOnStep(i, safeFocus, toggleId))}
              onEnemyLevel={(v) => edit('enemy.level', (i) => withEnemy(i, { level: v }))}
              onEnemyTier={(v) => edit('enemy.tier', (i) => withEnemyTier(i, v))}
              onOpenConvert={(zoneKey, modifierId) => {
                setOpenZone(zoneKey);
                setDrawerScroll(`contrib-${modifierId}`);
              }}
              onEnemyRes={(element, v) => edit(`enemy.res.${element}`, (i) => withEnemyRes(i, element, v))}
              onMatchNameType={setMatchNameType}
              onClearStep={clearStep}
              onApplyAll={applyTogglesToAll}
              onRandomize={randomize}
              onLoadPreset={loadPreset}
              onLoadView={loadView}
              onSaveView={saveView}
              onDeleteView={deleteView}
            />
          </div>
        </main>

        <footer className="footer">
          <span>
            <strong>GachaDamageCalc</strong> · 代码 MIT · 数据由个人整理，仅供参考 ·{' '}
            <a href="/third-party-notices.txt" target="_blank" rel="noopener noreferrer">
              第三方许可
            </a>
          </span>
          <span>首发针对《鸣潮》。</span>
          <span>本站为非官方粉丝工具，与游戏发行方无关。计算结果只是估计。v0.1 范围：最多 50 人，不推广、不收费。</span>
          <span>
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={() => {
                removeStore('doc');
                removeStore('views');
                removeStore('calib');
                setDocActionError(undefined);
                setRejectedViews([]);
                resetAll();
                setViews([]);
                setRecords(SEED_RECORDS);
                pushToast('本机存储已清除。', 'info');
              }}
            >
              <Icon name="trash" /> 清除本机存储
            </button>
          </span>
        </footer>
      </div>

      {drawerZone && (
        <ZoneDrawer
          zone={drawerZone}
          slot={Math.max(drawerSlot, 0)}
          stepIndex={safeFocus}
          modifiers={modifiers}
          inactive={drawerInactive}
          converts={converts}
          convertCopy={plugin.inputs?.convert}
          data={data}
          scrollTo={drawerScroll}
          onClose={closeDrawer}
        />
      )}
      {openHitDrawer && timelineActive && timelineResult?.ok && !timelineLocalInvalid && (() => {
        const liveHit = timelineResult.actions
          .find((a) => a.actionId === openHitDrawer.actionId)
          ?.hits.find((h) => h.hitId === openHitDrawer.hitId);
        if (!liveHit) return null;
        const hz = liveHit.step.zonesByMode[mode].find((z) => z.key === openHitDrawer.zoneKey);
        if (!hz) return null;
        const hSlot = liveHit.step.zones.findIndex((z) => z.key === openHitDrawer.zoneKey);
        const hitMods = new Map<string, Modifier>(modifiers);
        for (const m of liveHit.projectedModifiers) hitMods.set(m.id, m);
        return (
          <ZoneDrawer
            zone={hz}
            slot={Math.max(hSlot, 0)}
            stepIndex={liveHit.stepIndex}
            modifiers={hitMods}
            inactive={liveHit.step.inactive}
            data={data}
            onClose={closeDrawer}
          />
        );
      })()}
      <TimelineDeleteDialog
        open={pendingStepDelete !== null}
        targetLabel={
          pendingStepDelete
            ? `第 ${pendingStepDelete.indices.map((n) => n + 1).join('、')} 步`
            : ''
        }
        dependencies={pendingStepDelete?.dependencies ?? []}
        onConfirm={(choice) => {
          if (!pendingStepDelete) return;
          const { indices } = pendingStepDelete;
          setPendingStepDelete(null);
          edit('step.remove', (i) => {
            const formerIds = new Map<number, string>();
            for (const idx of indices) {
              const s = i.rotation.steps[idx];
              if (s) formerIds.set(idx, s.action.id);
            }
            const next = removeSteps(i, indices);
            if (!next.timeline) return next;
            return {
              ...next,
              timeline:
                choice === 'cascade'
                  ? cascadeDeleteStepsInTimeline(next.timeline, indices)
                  : markStepsDeletedInTimeline(next.timeline, indices, formerIds),
            };
          });
          setSelected(new Set());
          setOpenZone(null);
          pushToast(`已删除 ${indices.length} 个步骤。`, 'bad', { label: '撤销', run: undo });
          const firstDeleted = Math.min(...indices);
          window.requestAnimationFrame(() => {
            const rot = document.getElementById('rotation');
            const rows = rot?.querySelectorAll<HTMLElement>('.step-list > li');
            const rowTarget =
              rows && rows.length > 0
                ? rows[Math.min(firstDeleted, rows.length - 1)]?.querySelector<HTMLElement>(
                    'button, select, input',
                  )
                : null;
            const fallback =
              rowTarget ??
              rot?.querySelector<HTMLElement>('.btn-primary') ??
              rot?.querySelector<HTMLElement>('button');
            fallback?.focus();
          });
        }}
        onCancel={() => {
          const el = pendingStepDelete?.triggerEl ?? null;
          setPendingStepDelete(null);
          window.requestAnimationFrame(() => el?.focus());
        }}
      />

      <div className="toast-host" role="region" aria-live="polite" aria-label="提示与撤销">
        {toasts.map((t) => (
          <div className="toast" key={t.id} data-tone={t.tone} role="status">
            <Icon name={t.tone === 'bad' ? 'warn' : t.tone === 'ok' ? 'check' : 'info'} />
            <span>{t.message}</span>
            {t.action && (
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => {
                  t.action?.run();
                  setToasts((xs) => xs.filter((x) => x.id !== t.id));
                }}
              >
                <Icon name="undo" /> {t.action.label}
              </button>
            )}
            <button
              type="button"
              className="btn btn-ghost btn-icon btn-sm"
              aria-label="关闭提示"
              onClick={() => setToasts((xs) => xs.filter((x) => x.id !== t.id))}
            >
              <Icon name="close" />
            </button>
          </div>
        ))}
      </div>
    </div>
  );
}

/**
 * First-screen shell shown while the data chunk is still loading or failed to
 * load. It paints the top bar brand and the hero section without any game
 * data, so the hero is on screen before the data chunk is fetched, parsed and
 * checked.
 *
 * The hero mirrors the loaded hero element for element: the data version, the
 * step count and the team size are not known yet, so they are reserved by
 * hidden placeholders of the same shape, and the data note is the same text.
 * The loading status or the error sits below the hero, outside it, so the
 * hero box keeps its size and content area when the data arrives and the
 * first paint of the hero stays the largest contentful paint.
 * No results, ledger or unpublished notices are rendered here, and nothing is
 * written to local storage.
 */
function BootShell({
  plugin,
  error,
  onRetry,
}: {
  plugin: GamePlugin | undefined;
  error: string | undefined;
  onRetry: () => void;
}) {
  const zoneCount = plugin?.zones.length;
  return (
    <div className="shell">
      <header className="topbar">
        <span className="brand">
          <BrandMark />
          <span className="brand-text">
            <span className="brand-name">GachaDamageCalc</span>
            <span className="brand-sub">乘区管线 · 估算台</span>
          </span>
        </span>
      </header>
      <div className="wrap">
        <section className="hero">
          <div>
            <span className="eyebrow">
              DAMAGE PIPELINE · <span className="hero-reserve">0.0-m0-draft.0</span>
            </span>
            <h1 className="hero-title">
              {zoneCount ? `把一段伤害，拆成 ${zoneCount} 个乘区。` : 'GachaDamageCalc'}
            </h1>
            <p className="hero-lede">
              录入构筑与轮次，逐项打开增益，实时看到每个乘区怎么把基础数值推到最终数字。
              所有结果为估算，未经实测对照。
            </p>
            <div className="hero-tags">
              <span className="chip" data-tone="gold">当前游戏</span>
              <span className="chip hero-reserve" data-tone="cyan" aria-hidden="true">0 步轮次</span>
              {zoneCount ? <span className="chip" data-tone="violet">{zoneCount} 个乘区</span> : null}
              <span className="chip hero-reserve" aria-hidden="true">0 人队伍</span>
            </div>
          </div>
          <div className="hero-side">
            <p className="notice" data-tone="info">
              <Icon name="info" />
              <span>{ESTIMATE_NOTICE}</span>
            </p>
            <p className="tiny muted">
              数据状态 <strong>draft</strong> · C01–C10 对照未进行 · 计算结果不是官方数值。
              截图与账号信息不进仓库。
            </p>
          </div>
        </section>
        <div className="boot-status">
          {error ? (
            <>
              <Notice tone="bad">数据加载失败：{error}</Notice>
              <p>
                <button type="button" className="btn btn-sm" onClick={onRetry}>
                  重试加载
                </button>
              </p>
            </>
          ) : (
            <p className="tiny muted" role="status">
              正在载入数据与校验 manifest…
            </p>
          )}
        </div>
      </div>
    </div>
  );
}

export function App() {
  const [gameId, setGameId] = useState(gamePlugins[0]?.id ?? '');
  const [loaded, setLoaded] = useState<{ gameId: string; data: GameData } | undefined>();
  const [error, setError] = useState<string | undefined>();
  const [attempt, setAttempt] = useState(0);
  const plugin = findPlugin(gameId);

  useEffect(() => {
    let cancelled = false;
    const p = findPlugin(gameId);
    if (!p) return;
    // Start the asynchronous load right away: useEffect runs after the first
    // commit, so the shell and hero are already rendered, and the lazy data
    // chunk (dynamic import.meta.glob) never blocks that render. No animation
    // frame or timer is involved, so a background tab cannot stall the load.
    p.loadData().then(
      (data) => {
        if (!cancelled) {
          setError(undefined);
          setLoaded({ gameId, data });
        }
      },
      (e: unknown) => {
        if (!cancelled) setError(e instanceof Error ? e.message : String(e));
      },
    );
    return () => {
      cancelled = true;
    };
  }, [gameId, attempt]);

  const data = loaded?.gameId === gameId ? loaded.data : undefined;

  const retry = () => {
    setError(undefined);
    setAttempt((n) => n + 1);
  };

  return (
    <>
      <Sky />
      {plugin && data ? (
        <Workspace key={gameId} plugin={plugin} data={data} gameId={gameId} onGame={setGameId} />
      ) : (
        <BootShell plugin={plugin} error={error} onRetry={retry} />
      )}
    </>
  );
}
