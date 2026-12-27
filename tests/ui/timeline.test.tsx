// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../../src/ui/App';
import { exportBuild, exportBuildChecked, importBuild } from '../../src/schema/safeImport';
import type { TimelineSpec } from '../../src/schema/timeline';
import { wuwaPlugin } from '../../src/games/wuwa/plugin';
import {
  buildTimelineTracks,
  clampWindowDrag,
  collectInvalidRefs,
  deleteActionCascade,
  deleteActionKeepRefs,
  deleteHitKeepRefs,
  deleteTrackKeepRefs,
  findActionDependencies,
  findStepDependencies,
  formatTimeValue,
  markStepsDeletedInTimeline,
  parseTimeInput,
  timelineIssueTone,
} from '../../src/ui/timeline/model';
import { evaluateBuild } from '../../src/engine';

beforeEach(() => {
  window.localStorage.clear();
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const ready = () => screen.findByRole('table', { name: '乘区明细' });
const readyTimeline = () => screen.findByRole('switch', { name: '启用时间轴' });
const timelineSection = () => document.getElementById('timeline') as HTMLElement;
const timelineSwitch = () => within(timelineSection()).getByRole('switch', { name: '启用时间轴' });

describe('timeline model & unit parsing', () => {
  it('parses ms and s strings strictly without float multiplication and enforces 3,600,000 ms cap', () => {
    expect(parseTimeInput('0', 'ms')).toEqual({ ok: true, ms: 0 });
    expect(parseTimeInput(' 1500 ', 'ms')).toEqual({ ok: true, ms: 1500 });
    expect(parseTimeInput('1.5', 's')).toEqual({ ok: true, ms: 1500 });
    expect(parseTimeInput('1.005', 's')).toEqual({ ok: true, ms: 1005 });
    expect(parseTimeInput('3600', 's')).toEqual({ ok: true, ms: 3_600_000 });
    expect(formatTimeValue(1500, 's')).toBe('1.5');
    expect(formatTimeValue(1000, 's')).toBe('1');

    // Invalid formats rejected
    for (const bad of ['-1', '+1', '1.5', '1e3', '1,000', 'NaN', 'Infinity']) {
      expect(parseTimeInput(bad, 'ms').ok).toBe(false);
    }
    for (const bad of ['-0.5', '+1.0', '.5', '1.', '1.2345', '1e2', 'abc']) {
      expect(parseTimeInput(bad, 's').ok).toBe(false);
    }
    expect(parseTimeInput('', 'ms')).toMatchObject({ ok: false, code: 'required' });
    expect(parseTimeInput('3600001', 'ms')).toMatchObject({ ok: false, code: 'limit' });
    expect(parseTimeInput('3600.001', 's')).toMatchObject({ ok: false, code: 'limit' });
  });

  it('maps warning display tones per spec (off-field/stack-capped/stack-override -> info, others -> warn)', () => {
    expect(timelineIssueTone({ level: 'warn', code: 'timeline.off-field', message: 'm' })).toBe('info');
    expect(timelineIssueTone({ level: 'warn', code: 'timeline.stack-capped', message: 'm' })).toBe('info');
    expect(timelineIssueTone({ level: 'warn', code: 'timeline.stack-override', message: 'm' })).toBe('info');
    expect(timelineIssueTone({ level: 'warn', code: 'timeline.coverage', message: 'm' })).toBe('warn');
    expect(timelineIssueTone({ level: 'error', code: 'timeline.schema', message: 'm' })).toBe('bad');
  });

  it('clears actionId, hitId, AND existing deletedHit when deleting a referenced action', () => {
    const tl: TimelineSpec = {
      version: 1,
      enabled: true,
      durationMs: 10000,
      actions: [
        {
          id: 'a1',
          type: 'damage',
          kind: 'skill',
          characterId: 'c1',
          stepIndex: 0,
          stepActionId: 's1',
          occurrence: 0,
          startMs: 0,
          endMs: 1000,
          hits: [{ id: 'h1', hitAtMs: 500 }],
        },
      ],
      buffs: [
        {
          id: 'b1',
          label: 'Test',
          source: { kind: 'manual' },
          target: { kind: 'track' },
          trigger: {
            kind: 'event',
            on: { event: 'hit', actionId: 'a1', deletedHit: { formerId: 'h-old' } },
            durationMs: 3000,
          },
          stacking: { maxStacks: 5, increment: 1 },
          decay: { kind: 'all' },
          refresh: 'refresh',
        },
      ],
    };
    const next = deleteActionKeepRefs(tl, 'a1');
    const trig = next.buffs[0]!.trigger;
    expect(trig.kind).toBe('event');
    if (trig.kind === 'event') {
      expect(trig.on.deletedAction).toEqual({ formerId: 'a1' });
      expect(trig.on.actionId).toBeUndefined();
      expect(trig.on.hitId).toBeUndefined();
      expect(trig.on.deletedHit).toBeUndefined();
    }
    expect(findActionDependencies(tl, 'a1')).toHaveLength(1);
    const cascaded = deleteActionCascade(tl, 'a1');
    expect(cascaded.actions).toHaveLength(0);
    expect(cascaded.buffs).toHaveLength(0);
  });

  it('writes deletedStep, deletedHit, and deletedEffectTrack markers and collects all 4 kinds', async () => {
    const data = await wuwaPlugin.loadData();
    const input = wuwaPlugin.sampleInput!(data);
    const tl: TimelineSpec = {
      version: 1,
      enabled: true,
      durationMs: 10000,
      actions: [
        {
          id: 'a1',
          type: 'damage',
          kind: 'skill',
          characterId: input.main.characterId,
          stepIndex: 0,
          stepActionId: input.rotation.steps[0]!.action.id,
          occurrence: 0,
          startMs: 0,
          endMs: 1000,
          hits: [{ id: 'h1', hitAtMs: 500 }],
          effectStackTrackId: 'track-1',
        },
      ],
      buffs: [
        {
          id: 'track-1',
          label: 'Track',
          source: { kind: 'manual' },
          target: { kind: 'track' },
          trigger: { kind: 'event', on: { event: 'hit', actionId: 'a1', hitId: 'h1' }, durationMs: 3000 },
          stacking: { maxStacks: 5, increment: 1 },
          decay: { kind: 'all' },
          refresh: 'refresh',
        },
      ],
    };

    expect(findStepDependencies(tl, [0]).length).toBeGreaterThanOrEqual(1);
    const stepMarked = markStepsDeletedInTimeline(tl, [0], new Map([[0, 's-old']]));
    const hitMarked = deleteHitKeepRefs(stepMarked, 'a1', 'h1');
    const trackMarked = deleteTrackKeepRefs(hitMarked, 'track-1');
    const refs = collectInvalidRefs(trackMarked, input);
    expect(refs.map((r) => r.kind)).toContain('deletedStep');
    expect(refs.map((r) => r.kind)).toContain('deletedEffectTrack');
    const refsHit = collectInvalidRefs(hitMarked, input);
    expect(refsHit.map((r) => r.kind)).toContain('deletedHit');
  });

  it('builds presence track exclusively from presenceBlocks with empty blocks array', async () => {
    const data = await wuwaPlugin.loadData();
    const base = wuwaPlugin.sampleInput!(data);
    const input = {
      ...base,
      timeline: {
        version: 1 as const,
        enabled: true,
        durationMs: 10000,
        actions: [
          {
            id: 'a1',
            type: 'damage' as const,
            kind: 'skill' as const,
            characterId: base.main.characterId,
            stepIndex: 0,
            stepActionId: base.rotation.steps[0]!.action.id,
            occurrence: 0,
            startMs: 500,
            endMs: 1000,
            hits: [{ id: 'h1', hitAtMs: 800 }],
          },
        ],
        buffs: [],
      },
    };
    const ev = evaluateBuild(wuwaPlugin, data, input);
    expect(ev.mode).toBe('timeline');
    if (ev.mode === 'timeline') {
      const tracks = buildTimelineTracks(input.timeline, ev.result, data, input, wuwaPlugin);
      const presence = tracks.find((t) => t.id === 'presence');
      expect(presence).toBeDefined();
      expect(presence!.blocks).toEqual([]);
      expect(presence!.presenceBlocks.length).toBeGreaterThan(0);
      expect(presence!.presenceBlocks[0]!.startMs).toBe(0);
      expect(presence!.presenceBlocks[0]!.endMs).toBe(10000);
    }
  });
});

describe('timeline UI interaction & a11y', () => {
  it('defaults to switch off (static snapshot), preserves draft across toggle, and cancels back to switch', async () => {
    const { container } = render(<App />);
    await ready();

    const sw = timelineSwitch();
    expect(sw).toHaveAttribute('aria-checked', 'false');
    expect(within(timelineSection()).getByText(/关闭时与既有静态快照结果完全一致/)).toBeInTheDocument();

    // First toggle opens creation draft form with blank durationMs
    fireEvent.click(sw);
    expect(sw).toHaveAttribute('aria-checked', 'true');
    expect(within(timelineSection()).getByText('草稿 · 当前仍为静态快照')).toBeInTheDocument();
    const durInput = within(timelineSection()).getByLabelText(/周期时长/);
    expect(durInput).toHaveValue('');

    // Type draft duration, toggle switch off, then back on -> draft preserved
    fireEvent.change(durInput, { target: { value: '15000' } });
    fireEvent.click(sw);
    expect(sw).toHaveAttribute('aria-checked', 'false');
    fireEvent.click(sw);
    expect(within(timelineSection()).getByLabelText(/周期时长/)).toHaveValue('15000');

    // Cancel discards draft
    fireEvent.click(within(timelineSection()).getByRole('button', { name: '取消' }));
    expect(sw).toHaveAttribute('aria-checked', 'false');
    fireEvent.click(sw);
    expect(within(timelineSection()).getByLabelText(/周期时长/)).toHaveValue('');

    // Create and enable timeline
    fireEvent.change(within(timelineSection()).getByLabelText(/周期时长/), { target: { value: '20000' } });
    fireEvent.click(within(timelineSection()).getByRole('button', { name: '创建并启用' }));

    // ResultStage switches to timeline mode & shows static comparison
    expect(document.getElementById('result-title')).toHaveTextContent(/时间轴总伤/);
    expect(within(timelineSection()).getByText('静态快照（对照）')).toBeInTheDocument();
    // Zero inline style attributes
    expect(container.querySelectorAll('[style]')).toHaveLength(0);

    // Turning off preserves timeline and restores static snapshot mode
    fireEvent.click(timelineSwitch());
    expect(screen.getByText(/静态快照 · 整轮总计/)).toBeInTheDocument();
    expect(within(timelineSection()).getByText(/已保存的时间轴内容会保留/)).toBeInTheDocument();
  });

  it('supports unit switching, blocks unit switch on invalid input, and validates Buff window endMs > startMs', async () => {
    render(<App />);
    await ready();

    fireEvent.click(timelineSwitch());
    fireEvent.change(within(timelineSection()).getByLabelText(/周期时长/), { target: { value: '10000' } });
    fireEvent.click(within(timelineSection()).getByRole('button', { name: '创建并启用' }));

    // Default unit is ms; switch to s
    const secBtn = within(timelineSection()).getByRole('button', { name: '秒（s）' });
    fireEvent.click(secBtn);
    expect(secBtn).toHaveAttribute('aria-pressed', 'true');
    const cycleInput = document.getElementById('tl-cycle-duration') as HTMLInputElement;
    expect(cycleInput.value).toBe('10');
    expect(cycleInput).toHaveAttribute('inputmode', 'decimal');

    // Enter invalid value (>3 decimals) -> aria-invalid=true and unit switch blocked
    fireEvent.change(cycleInput, { target: { value: '1.2345' } });
    fireEvent.blur(cycleInput);
    expect(cycleInput).toHaveAttribute('aria-invalid', 'true');
    const msBtn = within(timelineSection()).getByRole('button', { name: '毫秒（ms）' });
    expect(msBtn).toHaveAttribute('aria-disabled', 'true');
    fireEvent.click(msBtn);
    expect(secBtn).toHaveAttribute('aria-pressed', 'true');

    // Fix cycle duration and switch back to ms
    fireEvent.change(cycleInput, { target: { value: '10' } });
    fireEvent.blur(cycleInput);
    expect(cycleInput).not.toHaveAttribute('aria-invalid');
    fireEvent.click(msBtn);
    expect(msBtn).toHaveAttribute('aria-pressed', 'true');

    // Add a Buff (default explicit window) and make endMs == startMs -> error
    fireEvent.click(within(timelineSection()).getByRole('button', { name: '+ 新增 Buff' }));
    const endInput = within(timelineSection()).getByLabelText(/结束时间（不含）/);
    fireEvent.change(endInput, { target: { value: '0' } });
    fireEvent.blur(endInput);
    expect(endInput).toHaveAttribute('aria-invalid', 'true');
    expect(within(timelineSection()).getByText(/Buff 结束时间必须晚于开始时间。/)).toBeInTheDocument();
  });

  it('shows F52-F56 only in unverified policies region and keeps unverified badge on non-default switch', async () => {
    render(<App />);
    await ready();

    fireEvent.click(timelineSwitch());
    fireEvent.change(within(timelineSection()).getByLabelText(/周期时长/), { target: { value: '10000' } });
    fireEvent.click(within(timelineSection()).getByRole('button', { name: '创建并启用' }));

    // Expand F52-F56 policy panel
    fireEvent.click(within(timelineSection()).getByRole('button', { name: '展开五项设置' }));
    for (const ref of ['F52', 'F53', 'F54', 'F55', 'F56']) {
      expect(within(timelineSection()).getAllByText(new RegExp(ref)).length).toBeGreaterThan(0);
    }

    // Open F52 detail popover and close with Escape
    const tipBtn = within(timelineSection()).getByRole('button', { name: 'F52 命中时刻未核实，查看说明' });
    fireEvent.click(tipBtn);
    expect(within(timelineSection()).getByText(/技能的前摇和命中帧数尚未确认/)).toBeInTheDocument();
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(within(timelineSection()).queryByText(/技能的前摇和命中帧数尚未确认/)).toBeNull();

    // Change F55 to non-default: unverified badge still present
    const removeAny = within(timelineSection()).getByRole('radio', { name: '任何切人时移除' });
    fireEvent.click(removeAny);
    expect(removeAny).toBeChecked();
    expect(within(timelineSection()).getAllByText('未核实').length).toBeGreaterThan(0);
  });

  it('opens dependency dialog when deleting a referenced rotation step and supports cascade or keep-mark', async () => {
    render(<App />);
    await ready();

    fireEvent.click(timelineSwitch());
    fireEvent.change(within(timelineSection()).getByLabelText(/周期时长/), { target: { value: '10000' } });
    fireEvent.click(within(timelineSection()).getByRole('button', { name: '创建并启用' }));
    fireEvent.click(within(timelineSection()).getByRole('button', { name: '+ 伤害动作' }));

    // Delete step 1 in RotationEditor -> triggers TimelineDeleteDialog
    const rotSection = document.getElementById('rotation') as HTMLElement;
    const delButtons = within(rotSection).getAllByRole('button', { name: /删除/ });
    fireEvent.click(delButtons[0]!);

    const dialog = await screen.findByRole('dialog');
    expect(dialog).toHaveAttribute('aria-modal', 'true');
    // Three radio options are NOT pre-selected
    const radios = within(dialog).getAllByRole('radio');
    expect(radios).toHaveLength(3);
    for (const r of radios) expect(r).not.toBeChecked();

    // Selecting cascade displays dependency list and live count
    fireEvent.click(within(dialog).getByRole('radio', { name: /同时删除相关条目/ }));
    expect(within(dialog).getByText(/将一并删除 1 个条目/)).toBeInTheDocument();

    // Escape cancels dialog
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).toBeNull();

    // Re-open and choose keep-mark -> writes deletedStep invalid ref badge
    fireEvent.click(delButtons[0]!);
    const dialog2 = await screen.findByRole('dialog');
    fireEvent.click(within(dialog2).getByRole('radio', { name: /保留相关条目并标记引用已失效/ }));
    fireEvent.click(within(dialog2).getByRole('button', { name: '确认' }));
    expect(within(timelineSection()).getAllByText(/引用已失效/).length).toBeGreaterThan(0);
  });

  it('escapes HTML characters in buff labels and formerId, and blocks >256 KiB export', async () => {
    const data = await wuwaPlugin.loadData();
    const base = wuwaPlugin.sampleInput!(data);
    const xssLabel = '<img src=x onerror=alert(1)>';
    const xssFormer = '<script>bad()</script>';
    const withXss = {
      ...base,
      timeline: {
        version: 1 as const,
        enabled: true,
        durationMs: 10000,
        actions: [
          {
            id: 'a1',
            type: 'damage' as const,
            kind: 'skill' as const,
            characterId: base.main.characterId,
            deletedStep: { formerId: xssFormer },
            occurrence: 0,
            startMs: 0,
            endMs: 1000,
            hits: [{ id: 'h1', hitAtMs: 500 }],
          },
        ],
        buffs: [
          {
            id: 'b1',
            label: xssLabel,
            source: { kind: 'manual' as const },
            target: { kind: 'track' as const },
            trigger: { kind: 'window' as const, startMs: 0, endMs: 5000 },
            refresh: 'refresh' as const,
            stacking: { maxStacks: 5, increment: 1 },
            decay: { kind: 'all' as const },
          },
        ],
      },
    };
    window.localStorage.setItem(
      'gdc.v1.doc',
      JSON.stringify({ gameId: base.gameId, file: exportBuild(withXss) }),
    );

    const { container } = render(<App />);
    await readyTimeline();

    // Rendered as plain text, zero injected <img> or <script> tags
    expect(container.querySelectorAll('img')).toHaveLength(0);
    expect(container.querySelectorAll('script')).toHaveLength(0);
    expect(within(timelineSection()).getAllByText(xssLabel).length).toBeGreaterThan(0);

    // Export size guard (>256 KiB blocked)
    const hugeNote = 'x'.repeat(270 * 1024);
    const hugeBuild = {
      ...base,
      customModifiers: [
        {
          id: 'huge-mod',
          label: hugeNote,
          source: 'manual',
          target: 'atkPct',
          op: 'add' as const,
          value: 0.1,
          appliesTo: 'always' as const,
          provenance: { status: 'draft' as const, gameVersion: '3.8', schemaVersion: 1, enteredAt: '2026-12-27', confidence: 'secondary' as const, sources: [] },
        },
      ],
    };
    const checked = exportBuildChecked(hugeBuild);
    expect(checked.ok).toBe(false);
  });
});

describe('regression tests for drag bounds, independent undo, size limits, static notices, and live hit details', () => {
  it('clampWindowDrag preserves original duration, clamps within durationMs, and ignores zero displacement', () => {
    expect(clampWindowDrag(0, 6000, 0, 'move', 10000)).toBeNull();
    // Moving 0-6000 right by 1000 stays 1000-7000 (keeps full 6000 duration)
    expect(clampWindowDrag(0, 6000, 1000, 'move', 10000)).toEqual({ startMs: 1000, endMs: 7000 });
    // Moving 8000-9500 right by 5000 clamps to 8500-10000 (within durationMs=10000)
    expect(clampWindowDrag(8000, 9500, 5000, 'move', 10000)).toEqual({ startMs: 8500, endMs: 10000 });
    // Moving already-clamped 8500-10000 further right produces no change (returns null)
    expect(clampWindowDrag(8500, 10000, 1000, 'move', 10000)).toBeNull();
    // Resizing endMs clamps to durationMs
    expect(clampWindowDrag(8000, 9500, 3000, 'resize', 10000)).toEqual({ startMs: 8000, endMs: 10000 });
  });

  it('preserves authored window duration when nudging an early-ended buff, clamps to cycle end, and keeps each drag as a separate undo step', async () => {
    const data = await wuwaPlugin.loadData();
    const base = wuwaPlugin.sampleInput!(data);
    const withEarlyEnd = {
      ...base,
      timeline: {
        version: 1 as const,
        enabled: true,
        durationMs: 10000,
        actions: [],
        buffs: [
          {
            id: 'b-early',
            label: '早停窗',
            source: { kind: 'manual' as const },
            target: { kind: 'track' as const },
            trigger: { kind: 'window' as const, startMs: 0, endMs: 6000 },
            endOn: [{ kind: 'at' as const, atMs: 2000 }],
            refresh: 'refresh' as const,
            stacking: { maxStacks: 5, increment: 1 },
            decay: { kind: 'all' as const },
          },
          {
            id: 'b-drag',
            label: '拖动窗',
            source: { kind: 'manual' as const },
            target: { kind: 'track' as const },
            trigger: { kind: 'window' as const, startMs: 8000, endMs: 9500 },
            refresh: 'refresh' as const,
            stacking: { maxStacks: 5, increment: 1 },
            decay: { kind: 'all' as const },
          },
        ],
      },
    };
    window.localStorage.setItem(
      'gdc.v1.doc',
      JSON.stringify({ gameId: base.gameId, file: exportBuild(withEarlyEnd) }),
    );

    render(<App />);
    await readyTimeline();

    // 1. Nudge early-ended buff (authored 0-6000, displayed 0-2000) right by +1000 ms via Shift+ArrowRight
    const earlyBtn = within(timelineSection()).getByRole('button', { name: /早停窗 0 毫秒–2000 毫秒/ });
    fireEvent.keyDown(earlyBtn, { key: 'ArrowRight', shiftKey: true });
    // Expand b-early in form and verify authored startMs=1000, endMs=7000 (original 6000 ms duration preserved!)
    fireEvent.click(document.getElementById('tl-buff-b-early')!.querySelector('button')!);
    expect(document.getElementById('tl-buff-b-early-win-start')).toHaveValue('1000');
    expect(document.getElementById('tl-buff-b-early-win-end')).toHaveValue('7000');

    // 2. Clamp drag within durationMs (10000 ms) and verify two independent drags undo one at a time
    const dragBtn = within(timelineSection()).getByRole('button', { name: /拖动窗 8000 毫秒–9500 毫秒/ });
    const lane = dragBtn.closest('.tl-track-lane') as HTMLElement;
    vi.spyOn(lane, 'getBoundingClientRect').mockReturnValue({
      width: 1000,
      height: 40,
      top: 0,
      left: 0,
      right: 1000,
      bottom: 40,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    });

    // Drag right past cycle end -> clamps to 8500-10000 (valid, no error)
    fireEvent.pointerDown(dragBtn, { clientX: 500, pointerId: 1 });
    fireEvent.pointerMove(dragBtn, { clientX: 900, pointerId: 1 });
    fireEvent.pointerUp(dragBtn, { clientX: 900, pointerId: 1 });
    expect(within(timelineSection()).getByRole('button', { name: /拖动窗 8500 毫秒–10000 毫秒/ })).toBeInTheDocument();

    // Independent drag #2: move left 1000 ms -> 7500-9000
    const dragBtn2 = within(timelineSection()).getByRole('button', { name: /拖动窗 8500 毫秒–10000 毫秒/ });
    fireEvent.pointerDown(dragBtn2, { clientX: 500, pointerId: 2 });
    fireEvent.pointerMove(dragBtn2, { clientX: 400, pointerId: 2 });
    fireEvent.pointerUp(dragBtn2, { clientX: 400, pointerId: 2 });
    expect(within(timelineSection()).getByRole('button', { name: /拖动窗 7500 毫秒–9000 毫秒/ })).toBeInTheDocument();

    // First Undo restores 8500-10000 (NOT 8000-9500); second Undo restores 8000-9500
    const undoBtn = within(document.querySelector<HTMLElement>('.topbar')!).getByRole('button', { name: '撤销' });
    fireEvent.click(undoBtn);
    expect(within(timelineSection()).getByRole('button', { name: /拖动窗 8500 毫秒–10000 毫秒/ })).toBeInTheDocument();
    fireEvent.click(undoBtn);
    expect(within(timelineSection()).getByRole('button', { name: /拖动窗 8000 毫秒–9500 毫秒/ })).toBeInTheDocument();
  });

  it('annotates DiffStage and CalibrationPanel as static snapshot in timeline mode, hides static ResultStage table, and restores exact static totals when disabled', async () => {
    render(<App />);
    await ready();

    // Record static totals before enabling timeline
    const readTriple = () => ({
      noCrit: within(screen.getByRole('group', { name: '未暴击总计' })).getByText(/[\d,]+/).textContent,
      crit: within(screen.getByRole('group', { name: '暴击总计' })).getByText(/[\d,]+/).textContent,
      expected: within(screen.getByRole('group', { name: '期望总计' })).getByText(/[\d,]+/).textContent,
    });
    const before = readTriple();

    fireEvent.click(timelineSwitch());
    fireEvent.change(within(timelineSection()).getByLabelText(/周期时长/), { target: { value: '10000' } });
    fireEvent.click(within(timelineSection()).getByRole('button', { name: '创建并启用' }));

    // Static notices appear in both DiffStage and CalibrationPanel
    const notices = screen.getAllByText('静态快照：此面板显示静态快照结果，未使用时间轴。');
    expect(notices).toHaveLength(2);
    // Static 乘区明细 table is hidden while timeline mode is active
    expect(screen.queryByRole('table', { name: '乘区明细' })).toBeNull();

    // Disabling timeline restores static table and exact pre-timeline totals
    fireEvent.click(timelineSwitch());
    await ready();
    expect(readTriple()).toEqual(before);
    expect(screen.queryByText('静态快照：此面板显示静态快照结果，未使用时间轴。')).toBeNull();
  });

  it('opens confirmation dialog when deleting a referenced timeline action and updates/closes live hit detail and drawer on edit/undo', async () => {
    const data = await wuwaPlugin.loadData();
    const base = wuwaPlugin.sampleInput!(data);
    const withActionAndBuff = {
      ...base,
      timeline: {
        version: 1 as const,
        enabled: true,
        durationMs: 10000,
        actions: [
          {
            id: 'a1',
            type: 'damage' as const,
            kind: 'skill' as const,
            characterId: base.main.characterId,
            stepIndex: 0,
            stepActionId: base.rotation.steps[0]!.action.id,
            occurrence: 0,
            startMs: 0,
            endMs: 1000,
            hits: [{ id: 'h1', hitAtMs: 500 }],
          },
        ],
        buffs: [
          {
            id: 'b1',
            label: '依赖动作Buff',
            source: { kind: 'manual' as const },
            target: { kind: 'track' as const },
            trigger: { kind: 'event' as const, on: { event: 'hit' as const, actionId: 'a1', hitId: 'h1' }, durationMs: 3000 },
            refresh: 'refresh' as const,
            stacking: { maxStacks: 5, increment: 1 },
            decay: { kind: 'all' as const },
          },
        ],
      },
    };
    window.localStorage.setItem(
      'gdc.v1.doc',
      JSON.stringify({ gameId: base.gameId, file: exportBuild(withActionAndBuff) }),
    );

    render(<App />);
    await readyTimeline();

    // 1. Live hit detail updates when hitAtMs changes from 500 to 900
    const marker = within(timelineSection()).getByRole('button', { name: /500 毫秒，命中/ });
    fireEvent.click(marker);
    expect(within(timelineSection()).getByText('500 毫秒 · 本次命中结算时')).toBeInTheDocument();

    // Expand action a1 and edit hitAtMs to 900
    fireEvent.click(document.getElementById('tl-action-a1')!.querySelector('button')!);
    const hitInput = document.getElementById('tl-action-a1-hit-h1') as HTMLInputElement;
    fireEvent.change(hitInput, { target: { value: '900' } });
    fireEvent.blur(hitInput);
    expect(within(timelineSection()).getByText('900 毫秒 · 本次命中结算时')).toBeInTheDocument();
    expect(within(timelineSection()).queryByText('500 毫秒 · 本次命中结算时')).toBeNull();

    // Open hit ZoneDrawer, then click Undo -> drawer closes automatically
    fireEvent.click(within(timelineSection()).getByRole('button', { name: '查看本次命中的乘区' }));
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    const undoBtn = within(document.querySelector<HTMLElement>('.topbar')!).getByRole('button', { name: '撤销' });
    fireEvent.click(undoBtn);
    expect(screen.queryByRole('dialog')).toBeNull();

    // 2. Deleting referenced action a1 via UI opens confirmation dialog
    fireEvent.click(within(timelineSection()).getByRole('button', { name: '删除动作 a1' }));
    const delDialog = await screen.findByRole('dialog');
    expect(within(delDialog).getAllByRole('radio')).toHaveLength(3);
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('blocks both main Export button and Save View when build exceeds 256 KiB and reports storage failure on saveView', async () => {
    const data = await wuwaPlugin.loadData();
    const base = wuwaPlugin.sampleInput!(data);
    // Construct a valid build just under 256 KiB so it loads cleanly, then push it over 256 KiB in UI
    const makeMod = (n: number) => ({
      id: `near-cap-${n}`,
      label: `m${n}-${'x'.repeat(450)}`,
      source: 'manual',
      target: 'atkPct',
      op: 'add' as const,
      value: 0.001,
      appliesTo: 'always' as const,
      provenance: {
        status: 'draft' as const,
        gameVersion: '3.8',
        schemaVersion: 1,
        enteredAt: '2026-12-27',
        confidence: 'secondary' as const,
        sources: [],
      },
    });
    const nearCapBuild = {
      ...base,
      customModifiers: Array.from({ length: 10 }, (_, i) => makeMod(i)),
    };
    expect(exportBuildChecked(nearCapBuild).ok).toBe(true);
    window.localStorage.setItem(
      'gdc.v1.doc',
      JSON.stringify({ gameId: base.gameId, file: exportBuild(nearCapBuild) }),
    );

    const createObjUrl = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:mock');
    render(<App />);
    await ready();

    // Add a timeline and a buff with long label to push serialized JSON over 256 KiB
    fireEvent.click(timelineSwitch());
    fireEvent.change(within(timelineSection()).getByLabelText(/周期时长/), { target: { value: '10000' } });
    fireEvent.click(within(timelineSection()).getByRole('button', { name: '创建并启用' }));
    fireEvent.click(within(timelineSection()).getByRole('button', { name: '+ 新增 Buff' }));
    const labelInput = document.getElementById('tl-buff-buff-1-label') as HTMLInputElement;
    fireEvent.change(labelInput, { target: { value: 'y'.repeat(265 * 1024) } });

    // Main TopBar Export button blocks download and shows error toast
    const exportBtn = within(document.querySelector<HTMLElement>('.topbar')!).getByRole('button', { name: '导出' });
    fireEvent.click(exportBtn);
    expect(createObjUrl).not.toHaveBeenCalled();
    expect(within(document.querySelector<HTMLElement>('.toast-host')!).getByText(/超过 256 KiB，未导出/)).toBeInTheDocument();

    // ControlDeck Save View button also blocks saving >256 KiB and shows error toast
    const saveViewBtn = screen.getByRole('button', { name: /保存当前为新视图/ });
    fireEvent.click(saveViewBtn);
    expect(within(document.querySelector<HTMLElement>('.toast-host')!).getByText(/超过 256 KiB，无法保存视图/)).toBeInTheDocument();

    // Storage write failure on a normal build shows failure toast
    fireEvent.change(labelInput, { target: { value: 'short' } });
    const setItemSpy = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('QuotaExceededError');
    });
    try {
      fireEvent.click(saveViewBtn);
      expect(within(document.querySelector<HTMLElement>('.toast-host')!).getByText(/本机保存视图失败/)).toBeInTheDocument();
    } finally {
      setItemSpy.mockRestore();
    }
  });

  it('matches visible text in track button aria-labels and restores focus after delete confirm and invalid-ref repair', async () => {
    const data = await wuwaPlugin.loadData();
    const base = wuwaPlugin.sampleInput!(data);
    const tlBuild = {
      ...base,
      timeline: {
        version: 1 as const,
        enabled: true,
        durationMs: 12000,
        actions: [
          {
            id: 'a1',
            type: 'damage' as const,
            characterId: base.main.characterId,
            kind: 'skill' as const,
            startMs: 0,
            endMs: 1000,
            deletedStep: { formerId: 'removed-step' },
            occurrence: 1,
            hits: [{ id: 'h1', hitAtMs: 500 }],
          },
          {
            id: 'a2',
            type: 'damage' as const,
            characterId: base.main.characterId,
            kind: 'skill' as const,
            stepIndex: 0,
            stepActionId: base.rotation.steps[0]!.action.id,
            startMs: 1200,
            endMs: 2200,
            occurrence: 1,
            hits: [{ id: 'h1', hitAtMs: 1500 }],
          },
        ],
        buffs: [
          {
            id: 'b1',
            label: '测试增益',
            source: { kind: 'manual' as const },
            target: { kind: 'track' as const },
            trigger: { kind: 'window' as const, startMs: 0, endMs: 5000 },
            uncertain: ['refresh' as const],
            refresh: 'refresh' as const,
            stacking: { maxStacks: 5, increment: 1 },
            decay: { kind: 'all' as const },
          },
          {
            id: 'b2',
            label: '依赖动作增益',
            source: { kind: 'manual' as const },
            target: { kind: 'track' as const },
            trigger: { kind: 'event' as const, on: { event: 'hit' as const, actionId: 'a2' }, durationMs: 3000 },
            refresh: 'refresh' as const,
            stacking: { maxStacks: 5, increment: 1 },
            decay: { kind: 'all' as const },
          },
        ],
      },
    };
    const exported = exportBuild(tlBuild);
    const parsed = importBuild(exported);
    if (!parsed.ok) throw new Error('importBuild failed: ' + parsed.message);
    window.localStorage.setItem(
      'gdc.v1.doc',
      JSON.stringify({ gameId: base.gameId, file: exported }),
    );

    render(<App />);
    await readyTimeline();

    // 1. Invalid reference reselect restores focus to a logical element (not document.body)
    fireEvent.click(document.getElementById('tl-action-a1')!.querySelector('button')!);
    fireEvent.click(within(timelineSection()).getByRole('button', { name: /重新选择 动作 a1/ }));
    const picker = document.getElementById('tl-action-a1-step-picker') as HTMLSelectElement;
    expect(picker).not.toBeNull();
    fireEvent.change(picker, { target: { value: '0' } });
    await new Promise((r) => window.requestAnimationFrame(r));
    expect(document.activeElement).not.toBe(document.body);
    expect(document.getElementById('timeline')!.contains(document.activeElement)).toBe(true);

    // 2. WCAG 2.5.3: .tl-block-btn and .tl-resize-handle aria-label include visible text
    const blockBtn = document.querySelector<HTMLButtonElement>('.tl-block-btn');
    expect(blockBtn).not.toBeNull();
    const blockVisible = Array.from(blockBtn!.querySelectorAll('span'))
      .map((el) => (el.textContent ?? '').replace(/\s+/g, ' ').trim())
      .filter(Boolean)
      .join(' ');
    const blockName = (blockBtn!.getAttribute('aria-label') ?? '').replace(/\s+/g, ' ').trim();
    expect(blockName).toContain('测试增益');
    expect(blockName).toContain('0 毫秒–5000 毫秒');
    expect(blockName).toContain('未核实');
    expect(blockName).toBe(blockVisible);

    const resizeBtn = document.querySelector<HTMLButtonElement>('.tl-resize-handle');
    expect(resizeBtn).not.toBeNull();
    const resizeVisible = (resizeBtn!.textContent ?? '').trim();
    expect(resizeBtn!.getAttribute('aria-label') ?? '').toContain(resizeVisible);

    // 3. Confirming TimelineDeleteDialog for an action restores focus to a logical element (not document.body)
    fireEvent.click(within(timelineSection()).getByRole('button', { name: '删除动作 a2' }));
    const delDialog = await screen.findByRole('dialog');
    fireEvent.click(within(delDialog).getByLabelText(/同时删除相关条目/));
    fireEvent.click(within(delDialog).getByRole('button', { name: '确认' }));
    await new Promise((r) => window.requestAnimationFrame(r));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.activeElement).not.toBe(document.body);
    expect(document.getElementById('timeline')!.contains(document.activeElement)).toBe(true);
  });
});
